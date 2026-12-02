// Farm map data: fields (outlines) and pins, stored in the client's own storage.
import { shapeAcres } from './geo.js';
import { PIN_TYPES } from './geo.js';

const MAX_FIELDS_PER_IMPORT = 2000;

function cleanRings(rings) {
  return (Array.isArray(rings) ? rings : [])
    .map((r) => ({
      pts: (Array.isArray(r?.pts) ? r.pts : [])
        .filter(
          (p) => Array.isArray(p) && Number.isFinite(+p[0]) && Number.isFinite(+p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90,
        )
        .slice(0, 5000)
        .map((p) => [Math.round(+p[0] * 1e6) / 1e6, Math.round(+p[1] * 1e6) / 1e6]),
      ...(r?.hole ? { hole: true } : {}),
    }))
    .filter((r) => r.pts.length >= 3);
}

const text = (v, max = 120) =>
  String(v ?? '')
    .trim()
    .slice(0, max);

// Import outlines and pins (from KML/KMZ/GeoJSON parsed in the browser). Fields with the same
// name and farm are updated in place, so re-importing a corrected map doesn't duplicate.
export async function importMap(store, { fields = [], points = [] }) {
  const existing = await store.list('fields');
  const key = (f) => `${text(f.farm).toLowerCase()}|${text(f.name).toLowerCase()}`;
  const byKey = new Map(existing.map((f) => [key(f), f]));
  let created = 0;
  let updated = 0;
  for (const f of fields.slice(0, MAX_FIELDS_PER_IMPORT)) {
    const rings = cleanRings(f.rings);
    if (!rings.length) continue;
    const rec = {
      name: text(f.name) || 'Unnamed',
      farm: text(f.farm) || null,
      rings,
      acres: shapeAcres(rings),
      source: f.source || 'import',
    };
    const prior = byKey.get(key(rec));
    if (prior) {
      await store.update('fields', prior.id, rec);
      updated++;
    } else {
      await store.insert('fields', { ...rec, crop: null, plantDate: null });
      created++;
    }
  }
  let pins = 0;
  for (const p of points.slice(0, 2000)) {
    const lat = Number(p.lat);
    const lng = Number(p.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    await store.insert('farmPoints', cleanPin({ ...p, lat, lng }));
    pins++;
  }
  return { created, updated, pins };
}

export function cleanPin(p) {
  const lat = Number(p.lat);
  const lng = Number(p.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
    throw new Error('Enter a valid latitude and longitude.');
  return {
    name: text(p.name) || 'Pin',
    type: PIN_TYPES.some((t) => t.type === p.type) ? p.type : 'Other',
    farm: text(p.farm) || null,
    notes: text(p.notes, 500) || null,
    lat,
    lng,
  };
}

export function cleanFieldEdit(input) {
  return {
    name: text(input.name) || 'Unnamed',
    farm: text(input.farm) || null,
    crop: text(input.crop, 60).toUpperCase() || null,
    variety: text(input.variety, 60) || null,
    plantDate: /^\d{4}-\d{2}-\d{2}$/.test(input.plantDate || '') ? input.plantDate : null,
  };
}
