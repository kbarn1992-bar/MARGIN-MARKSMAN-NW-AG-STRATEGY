import { describe, expect, it } from 'vitest';
import { cropEtDays, curveKeyForCrop, kcOnDate, mondayIso, scheduledBand, weeklyEt, fetchOpenMeteo } from '../lib/irrigation/et.js';
import {
  cleanEvents,
  circleAcres,
  endsOn,
  marksFromPlan,
  pivotAcres,
  scheduledInches,
  travelDegrees,
  wetHours,
} from '../lib/irrigation/schedule.js';
import { pivotSettingsForDepth, planIrrigation, totalAvailableWater } from '../lib/irrigation/scheduler.js';
import { createMemoryStore } from '../lib/storage/memory.js';
import { buildConfig } from '../lib/config.js';
import { saveSchedule, suggestMarks, weekView } from '../lib/irrigation/service.js';

describe('ET (AIO curves)', () => {
  it('maps crops and builds Kc curves', () => {
    expect(curveKeyForCrop('potatoes')).toBe('POTATO');
    expect(curveKeyForCrop('mint')).toBeNull();
    expect(kcOnDate('POTATO', '2027-05-01', '2027-04-30')).toBeNull();
    expect(kcOnDate('POTATO', '2027-05-01', '2027-05-01')).toBeCloseTo(0.2);
    expect(kcOnDate('POTATO', '2027-05-01', '2027-07-10')).toBeCloseTo(0.95);
    expect(kcOnDate('POTATO', null, '2027-07-10')).toBeNull();
    expect(kcOnDate('ALFALFA', null, '2027-07-10')).toBeCloseTo(0.9);
  });
  it('turns reference ET into weekly crop ET', () => {
    const refDays = Array.from({ length: 7 }, (_, i) => ({ date: `2027-07-${String(12 + i).padStart(2, '0')}`, refEtIn: 0.25, rainIn: 0 }));
    const days = cropEtDays({ cropName: 'ALFALFA', refDays, ratio: 1.2 });
    expect(days[0].etIn).toBeCloseTo(0.27);
    expect(weeklyEt(days, '2027-07-12')).toBeCloseTo(1.89);
    expect(mondayIso('2027-07-18')).toBe('2027-07-12');
  });
  it('colours scheduled water against ET', () => {
    expect(scheduledBand(0.4, 1)).toBe('red');
    expect(scheduledBand(0.7, 1)).toBe('yellow');
    expect(scheduledBand(1.1, 1)).toBe('green');
    expect(scheduledBand(1.5, 1)).toBe('split');
    expect(scheduledBand(null, 1)).toBe('gray');
  });
  it('reads Open-Meteo in inches', async () => {
    const fetchImpl = async (url) => {
      expect(url).toContain('et0_fao_evapotranspiration');
      return {
        ok: true,
        json: async () => ({
          daily: { time: ['2027-07-01', '2027-07-02'], et0_fao_evapotranspiration: [6.35, null], precipitation_sum: [0.1, 0] },
        }),
      };
    };
    const days = await fetchOpenMeteo({ lat: 43, lng: -114, fetchImpl, today: '2027-07-02' });
    expect(days).toEqual([
      { date: '2027-07-01', refEtIn: 0.25, rainIn: 0.1, source: 'measured' },
      { date: '2027-07-02', refEtIn: null, rainIn: 0, source: 'forecast' },
    ]);
  });
});

describe('weekly schedule (AIO shape)', () => {
  const ev = (day, half, type) => ({ day, half, type });
  it('counts wet hours across half-day marks', () => {
    expect(wetHours([ev(0, 'am', 'on'), ev(1, 'am', 'off')])).toBe(24);
    expect(wetHours([ev(0, 'pm', 'off')], true)).toBe(17);
    expect(wetHours([ev(6, 'pm', 'on')])).toBe(168 - (6 * 24 + 17));
    expect(endsOn([ev(6, 'pm', 'on')])).toBe(true);
    expect(cleanEvents([ev(0, 'am', 'on'), ev(0, 'am', 'off'), ev(9, 'am', 'on'), { day: 1, half: 'noon', type: 'on' }])).toEqual([
      ev(0, 'am', 'off'),
    ]);
  });
  it('turns hours into inches with GPM and acres', () => {
    expect(scheduledInches({ events: [ev(0, 'am', 'on'), ev(1, 'am', 'off')], gpm: 1000, acres: 130 })).toBeCloseTo(0.41, 2);
    expect(scheduledInches({ events: [], gpm: null, acres: 130 })).toBeNull();
  });
  it('works out pivot acres', () => {
    expect(travelDegrees(0, 0)).toBe(360);
    expect(travelDegrees(270, 90)).toBe(180);
    expect(circleAcres(1300)).toBeCloseTo(121.9, 1);
    expect(pivotAcres({ lengthFt: 1300, reverseAngle: 270, forwardAngle: 90 })).toBeCloseTo(60.9, 1);
    expect(pivotAcres({ lengthFt: 1300, hasCornerMachine: true, fieldAcres: 150 })).toBe(150);
  });
});

describe('water balance', () => {
  const field = { name: 'P1', soil: { awcInPerFt: 1.5 }, rootZoneFt: 2, pivot: { appAt100PctIn: 0.2, fullCircleHoursAt100: 12 } };
  it('needs soil data', () => {
    expect(totalAvailableWater(field)).toBe(3);
    expect(() => planIrrigation({ name: 'x' }, [])).toThrow(/AWC/);
  });
  it('sets the percent timer for a depth', () => {
    expect(pivotSettingsForDepth(1, field.pivot)).toEqual({ percentTimer: 20, appliedGrossIn: 1, revolutionHours: 60 });
    expect(pivotSettingsForDepth(0.1, field.pivot).percentTimer).toBe(100);
  });
  it('irrigates before the crop is stressed and counts rain', () => {
    const days = Array.from({ length: 14 }, (_, i) => ({ date: `2027-07-${String(1 + i).padStart(2, '0')}`, etIn: 0.3, rainIn: 0 }));
    const plan = planIrrigation(field, days, { startDepletionIn: 1.0, mad: 0.5, maxApplicationPerPassIn: 1.0 });
    expect(plan.events.length).toBeGreaterThan(0);
    expect(plan.stressDays).toBe(0);
    expect(plan.events[0].date).toBe('2027-07-01');
    const wet = planIrrigation(
      field,
      days.map((d) => ({ ...d, rainIn: 0.4 })),
      { startDepletionIn: 0 },
    );
    expect(wet.events).toHaveLength(0);
  });
  it('turns plan events into on/off marks', () => {
    const marks = marksFromPlan([{ date: '2027-07-13', netIn: 0.85 }], '2027-07-12', { gpm: 1000, acres: 130, efficiency: 0.85 });
    expect(marks[0]).toEqual({ day: 1, half: 'am', type: 'on' });
    expect(marks[1].type).toBe('off');
  });
});

describe('irrigation week view', () => {
  it('joins pivots, fields, schedules, ET and status', async () => {
    const store = createMemoryStore();
    const cfg = buildConfig({ env: {} });
    const f = await store.insert('fields', {
      name: 'North',
      crop: 'ALFALFA',
      acres: 125,
      rings: [
        {
          pts: [
            [-114, 43],
            [-113.99, 43],
            [-113.99, 43.01],
          ],
        },
      ],
    });
    const p = await store.insert('pivots', {
      name: 'Pivot 1',
      provider: 'simulator',
      externalId: 'SIM-1',
      fieldId: f.id,
      gpm: 900,
      lengthFt: 1300,
    });
    await saveSchedule(store, {
      pivotId: p.id,
      weekStart: '2027-07-14',
      events: [
        { day: 0, half: 'am', type: 'on' },
        { day: 2, half: 'am', type: 'off' },
      ],
    });
    const weather = async () =>
      Array.from({ length: 14 }, (_, i) => ({ date: `2027-07-${String(8 + i).padStart(2, '0')}`, refEtIn: 0.28, rainIn: 0 }));
    const view = await weekView(store, {
      weekStart: '2027-07-12',
      cfg,
      today: '2027-07-14',
      weather,
      statuses: new Map([['SIM-1', { statusLabel: 'Forward Wet' }]]),
    });
    expect(view.rows).toHaveLength(1);
    const row = view.rows[0];
    expect(row.acres).toBeCloseTo(121.9, 1);
    expect(row.scheduledIn).toBeCloseTo(0.78, 2);
    expect(row.etIn).toBeCloseTo(2.12, 1);
    expect(row.band).toBe('red');
    expect(row.status.statusLabel).toBe('Forward Wet');
    const { marks } = suggestMarks(row, cfg, '2027-07-12');
    expect(marks.some((m) => m.type === 'on')).toBe(true);
  });
});
