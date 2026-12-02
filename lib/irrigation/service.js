// Irrigation module glue: pivot registry, weekly schedules, ET per pivot, and the
// water-balance suggestion. Storage-agnostic; network calls are injectable for tests.
import { centroid } from '../map/geo.js';
import { addDaysIso, cropEtDays, fetchOpenMeteo, mondayIso, scheduledBand, weeklyEt } from './et.js';
import { cleanEvents, marksFromPlan, pivotAcres, scheduledInches } from './schedule.js';
import { planIrrigation } from './scheduler.js';

const n = (v) => {
  if (v === '' || v === null || v === undefined) return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};

export function cleanPivot(input) {
  const name = String(input.name || '')
    .trim()
    .slice(0, 120);
  if (!name) throw new Error('Give the pivot a name.');
  const lat = n(input.lat);
  const lng = n(input.lng);
  return {
    name,
    provider: String(input.provider || 'manual').slice(0, 30),
    externalId:
      String(input.externalId || '')
        .trim()
        .slice(0, 120) || null,
    farmGuid:
      String(input.farmGuid || '')
        .trim()
        .slice(0, 120) || null,
    fieldId: String(input.fieldId || '').trim() || null,
    gpm: n(input.gpm),
    lengthFt: n(input.lengthFt),
    fieldAcres: n(input.fieldAcres),
    hasCornerMachine: input.hasCornerMachine === true || input.hasCornerMachine === 'on',
    reverseAngle: n(input.reverseAngle),
    forwardAngle: n(input.forwardAngle),
    awcInPerFt: n(input.awcInPerFt),
    rootZoneFt: n(input.rootZoneFt),
    center: lat !== null && lng !== null ? [lng, lat] : null,
  };
}

// [lng, lat] for weather: the pivot's own center, else its field's outline, else the map center.
export function pivotLocation(pivot, field, mapCenter) {
  if (pivot.center) return pivot.center;
  const ring = field?.rings?.find((r) => !r.hole)?.pts;
  if (ring?.length) return centroid(ring);
  return mapCenter ? [mapCenter[1], mapCenter[0]] : null; // config stores [lat, lng]
}

export async function saveSchedule(store, { pivotId, weekStart, events, carryOn }) {
  const week = mondayIso(weekStart);
  const clean = { pivotId, weekStart: week, events: cleanEvents(events), carryOn: Boolean(carryOn) };
  const [existing] = await store.list('schedules', { where: { pivotId, weekStart: week } });
  return existing ? store.update('schedules', existing.id, clean) : store.insert('schedules', clean);
}

// Everything the irrigation page shows for one week. `weather(lat, lng)` returns reference days.
export async function weekView(store, { weekStart, cfg, today, weather, statuses = new Map() }) {
  const week = mondayIso(weekStart);
  const [pivots, fields, schedules] = await Promise.all([
    store.list('pivots'),
    store.list('fields'),
    store.list('schedules', { where: { weekStart: week } }),
  ]);
  const fieldById = new Map(fields.map((f) => [f.id, f]));
  const weatherCache = new Map();
  const rows = [];
  for (const p of pivots.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
    const field = p.fieldId ? fieldById.get(p.fieldId) : null;
    const sched = schedules.find((s) => s.pivotId === p.id) || { events: [], carryOn: false };
    const acres = pivotAcres({ ...p, fieldAcres: p.fieldAcres ?? field?.acres });
    const inches = scheduledInches({ events: sched.events, carryOn: sched.carryOn, gpm: p.gpm, acres });
    let et = null;
    let etDays = [];
    let etError = null;
    const loc = pivotLocation(p, field, cfg.map.center);
    if (field?.crop && loc && weather) {
      const key = loc.map((x) => x.toFixed(2)).join(',');
      try {
        if (!weatherCache.has(key)) weatherCache.set(key, weather(loc[1], loc[0]));
        const refDays = await weatherCache.get(key);
        etDays = cropEtDays({ cropName: field.crop, plantDate: field.plantDate, refDays, ratio: cfg.irrigation.alfalfaToGrassRatio });
        et = weeklyEt(etDays, week);
      } catch (error) {
        etError = error.message;
      }
    }
    rows.push({
      pivot: p,
      field,
      acres,
      schedule: sched,
      scheduledIn: inches,
      etIn: et,
      etDays,
      etError,
      band: scheduledBand(inches, et),
      status: statuses.get(p.externalId) || null,
    });
  }
  return { weekStart: week, weekEnd: addDaysIso(week, 6), today, rows };
}

// Water-balance suggestion for one pivot's week, as on/off marks.
export function suggestMarks(row, cfg, weekStart) {
  const irr = cfg.irrigation;
  const soilField = {
    name: row.pivot.name,
    soil: { awcInPerFt: row.pivot.awcInPerFt ?? irr.defaultAwcInPerFt },
    rootZoneFt: row.pivot.rootZoneFt ?? irr.defaultRootZoneFt,
  };
  if (!row.etDays.length)
    throw new Error('No ET for this pivot yet: link it to a field with a crop, and give the field or pivot a location.');
  const plan = planIrrigation(soilField, row.etDays, {
    mad: irr.managementAllowedDepletion,
    maxApplicationPerPassIn: irr.maxApplicationPerPassIn,
    systemEfficiency: irr.systemEfficiency,
    startDepletionIn: 0,
  });
  if (!row.pivot.gpm || !row.acres) throw new Error('Enter the pivot’s GPM and length (or acres) to turn the plan into run times.');
  return {
    plan,
    marks: marksFromPlan(plan.events, mondayIso(weekStart), { gpm: row.pivot.gpm, acres: row.acres, efficiency: irr.systemEfficiency }),
  };
}

export { fetchOpenMeteo };
