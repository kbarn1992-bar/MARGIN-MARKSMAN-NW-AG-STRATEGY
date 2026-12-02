import { describe, expect, it } from 'vitest';
import { createMemoryStore } from '../lib/storage/memory.js';
import { bayStats, daySeries, deltaStatus, formatRanges, inventoryBy, latestByPipe, lotStats, parseRanges } from '../lib/potato/math.js';
import {
  addCheck,
  addLoad,
  addTemp,
  addTreatment,
  bayView,
  logPipes,
  removeBay,
  removeSite,
  saveBay,
  saveLot,
  saveSite,
  yardView,
} from '../lib/potato/service.js';

describe('potato storage math', () => {
  it('reads pipe ranges', () => {
    expect(parseRanges('1-26, 30; 35 – 32 to')).toBeNull();
    expect(parseRanges('1-26, 30, 35 – 32')).toEqual([
      { from: 1, to: 26 },
      { from: 30, to: 30 },
      { from: 32, to: 35 },
    ]);
    expect(parseRanges('1 to 5')).toEqual([{ from: 1, to: 5 }]);
    expect(parseRanges('')).toEqual([]);
    expect(parseRanges('1-999999')).toBeNull();
    expect(
      formatRanges([
        { from: 1, to: 26 },
        { from: 30, to: 30 },
      ]),
    ).toBe('1–26, 30');
  });

  it('tracks pipes, cwt, pile height and shrink like AIO', () => {
    const bay = { id: 'b', pipeCount: 40, cwtPerPipe: 1000, pileHeight: 18 };
    const lot = { id: 'l', pipeRanges: [{ from: 1, to: 20 }] };
    const logs = [
      { lotId: 'l', date: '2026-01-02', type: 'haul', ranges: [{ from: 1, to: 10 }] },
      { lotId: 'l', date: '2026-01-03', type: 'fill', ranges: [{ from: 10, to: 10 }] },
      { lotId: 'l', date: '2026-01-01', type: 'haul', ranges: [{ from: 50, to: 60 }] }, // outside the lot: ignored
    ];
    const s = lotStats(bay, lot, logs);
    expect(s).toMatchObject({ pipeCount: 20, pipesFull: 11, pipesEmpty: 9, capacityCwt: 20000, currentCwt: 11000, runOut: 9000 });
    expect(lotStats({ ...bay, pileHeight: 9 }, lot, logs).currentCwt).toBe(5500);

    const measured = lotStats(bay, { ...lot, measuredCwt: 18000 }, logs);
    expect(measured.runOut).toBeCloseTo(8100);
    expect(measured.currentCwt).toBeCloseTo(9900);

    const b = bayStats(bay, [lot], logs, [{ cwt: 8500 }]);
    expect(b.capacityCwt).toBe(40000);
    expect(b.shrinkCwt).toBe(500);
    expect(b.shrinkPct).toBeCloseTo(500 / 20000);
    expect(bayStats(bay, [lot], logs, []).shrinkPct).toBeNull();
  });

  it('averages pile temps and grades top − bottom', () => {
    const temps = [
      { date: '2026-01-05', pipe: 1, position: 'Top', temp: 46 },
      { date: '2026-01-05', pipe: 3, position: 'Top', temp: 47 },
      { date: '2026-01-05', pipe: 2, position: 'Bottom', temp: 44.5 },
      { date: '2026-01-06', pipe: 1, position: 'Top', temp: 45 },
    ];
    expect(daySeries(temps)).toEqual([
      { date: '2026-01-05', top: 46.5, bottom: 44.5, delta: 2, readings: 3 },
      { date: '2026-01-06', top: 45, bottom: null, delta: null, readings: 1 },
    ]);
    expect(latestByPipe(temps)[0]).toMatchObject({ pipe: 1, top: { temp: 45, date: '2026-01-06' } });
    expect(deltaStatus(2, 60).level).toBe('ok');
    expect(deltaStatus(0.2, 60).level).toBe('tight');
    expect(deltaStatus(4, 60).level).toBe('wide');
    expect(deltaStatus(5, 10).level).toBe('ok'); // curing
    expect(deltaStatus(8, 10).level).toBe('wide');
  });
});

describe('potato storage records', () => {
  it('sets up a site, bay and fields, then logs the season', async () => {
    const store = createMemoryStore();
    await expect(saveSite(store, { name: ' ' })).rejects.toThrow(/name/);
    const site = await saveSite(store, { name: 'Home cellars' });
    await expect(saveBay(store, { siteId: 'nope', name: 'Bay 1' })).rejects.toThrow(/site/);
    const bay = await saveBay(store, { siteId: site.id, name: 'Bay 1', pipeCount: '40', cwtPerPipe: '1,000', fillDate: '2025-10-01' });
    expect(bay).toMatchObject({ pipeCount: 40, cwtPerPipe: 1000, pileHeight: 18 });

    const a = await saveLot(store, { bayId: bay.id, name: 'North 12', variety: 'Burbank', customer: 'Plant A', pipes: '1-20' });
    await expect(saveLot(store, { bayId: bay.id, name: 'Clash', pipes: '18-25' })).rejects.toThrow(/North 12/);
    await expect(saveLot(store, { bayId: bay.id, name: 'Too far', pipes: '41-45' })).rejects.toThrow(/1 to 40/);
    await saveLot(store, { bayId: bay.id, name: 'South 4', variety: 'Ranger', pipes: '21-40' });

    await expect(logPipes(store, { lotId: a.id, type: 'haul', pipes: '19-22', date: '2026-01-10' })).rejects.toThrow(/aren’t in it/);
    await logPipes(store, { lotId: a.id, type: 'haul', pipes: '1-10', date: '2026-01-10' });
    await addLoad(store, { bayId: bay.id, date: '2026-01-10', cwt: '9500', dest: 'Plant A' });
    await addTemp(store, { bayId: bay.id, date: '2026-01-11', pipe: '5', position: 'Top', temp: '46' });
    await addTemp(store, { bayId: bay.id, date: '2026-01-11', pipe: '6', position: 'Bottom', temp: '44.4' });
    await expect(addTemp(store, { bayId: bay.id, date: '2026-01-11', pipe: '99', position: 'Top', temp: '46' })).rejects.toThrow(/pipes/);
    await addCheck(store, { bayId: bay.id, date: '2026-01-11', results: { 'Fans running': 'ok', Bogus: 'issue' } }, ['Fans running']);
    const t = await addTreatment(store, {
      bayId: bay.id,
      lotId: a.id,
      date: '2026-01-12',
      product: 'Sprout Nip',
      rate: '16',
      rateUnit: 'ppm',
    });
    expect(t.cwtTreated).toBe(10000);

    const view = await bayView(store, bay.id);
    expect(view.stats).toMatchObject({ currentCwt: 30000, capacityCwt: 40000, runOut: 10000, loggedOut: 9500, shrinkCwt: 500 });
    expect(view.series[0].delta).toBe(1.6);
    expect(view.checks[0].results).toEqual({ 'Fans running': 'ok' });

    const yard = await yardView(store);
    expect(yard.sites[0].bays).toHaveLength(1);
    expect(inventoryBy('variety', yard.bays).map((r) => [r.name, r.currentCwt])).toEqual([
      ['Ranger', 20000],
      ['Burbank', 10000],
    ]);
    await expect(removeSite(store, site.id)).rejects.toThrow(/bays/);
    await expect(removeBay(store, bay.id)).rejects.toThrow(/fields/);
  });
});
