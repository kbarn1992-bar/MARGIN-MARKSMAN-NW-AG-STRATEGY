// Agworld integration (read-only), following AIO functions/index.js.
// JSON:API at {AGWORLD_API_BASE}/user_api/v1/..., auth header "Api-Token".
//   seasons   /user_api/v1/seasons
//   fields    /user_api/v1/fields?season_id=..&include=farm   (paged: page[number], page[size])
// Measurements arrive as strings with units ("34 acre", "50 ha").
import { shapeAcres, shapesFromGeoJson } from '../map/geo.js';

export function parseAreaToAcres(area) {
  const m = String(area ?? '').match(/^([\d.]+)\s*(\w+)/);
  if (!m) return null;
  const value = parseFloat(m[1]);
  return m[2].toLowerCase().startsWith('ha') ? Math.round(value * 2.47105 * 10) / 10 : value;
}

export function createAgworldClient({ env = process.env, fetchImpl = fetch } = {}) {
  const base = (env.AGWORLD_API_BASE || 'https://us.agworld.co').replace(/\/+$/, '');
  const token = env.AGWORLD_API_TOKEN;

  async function get(path, params = {}) {
    if (!token) throw new Error('Set AGWORLD_API_TOKEN to connect Agworld.');
    const res = await fetchImpl(`${base}${path}?${new URLSearchParams(params)}`, {
      headers: { Accept: 'application/vnd.api+json', 'Content-Type': 'application/vnd.api+json', 'Api-Token': token },
    });
    if (!res.ok) throw new Error(`Agworld API error ${res.status} on ${path}`);
    return res.json();
  }

  async function seasons() {
    const json = await get('/user_api/v1/seasons', { 'page[size]': '100' });
    return (json.data || []).map((s) => ({
      id: String(s.id),
      name: s.attributes?.name || String(s.id),
      startDate: s.attributes?.season_start_date || null,
      endDate: s.attributes?.season_end_date || null,
    }));
  }

  async function fieldsForSeason(seasonId) {
    const fields = [];
    const farms = {};
    for (let page = 1; page <= 100; page++) {
      const json = await get('/user_api/v1/fields', {
        'page[number]': String(page),
        'page[size]': '100',
        season_id: seasonId,
        include: 'farm',
      });
      fields.push(...(json.data || []));
      (json.included || []).forEach((r) => {
        if (r.type === 'farms') farms[r.id] = r.attributes?.name;
      });
      if (!json.data?.length || json.data.length < 100) break;
    }
    return fields.map((f) => toField(f, farms, seasonId));
  }

  return {
    base,
    configured: Boolean(token),
    async testConnection() {
      const list = await seasons();
      return { ok: true, detail: `Connected to Agworld. ${list.length} season(s) visible.` };
    },
    seasons,
    fieldsForSeason,
  };
}

// One Agworld field -> this app's field shape.
export function toField(f, farmsById, seasonId) {
  const a = f.attributes || {};
  const crops = a.crops || [];
  const shown = a.crop_name || null;
  const primary = (shown && crops.find((c) => c.crop_name === shown)) || crops.find((c) => c.crop_blend === 'primary') || crops[0] || null;
  const shapes = shapesFromGeoJson(a.boundary, a.name);
  const rings = shapes.flatMap((s) => s.rings);
  return {
    source: 'agworld',
    agworldId: String(f.id),
    agworldSeasonId: String(seasonId),
    name: a.name || String(f.id),
    farm: farmsById[a.farm_id] || null,
    crop: primary?.crop_name || shown,
    variety: primary?.variety_name || a.variety_name || null,
    plantDate: a.planting_date || a.plant_date || null,
    acres: parseAreaToAcres(a.area) ?? (rings.length ? shapeAcres(rings) : null),
    irrigationMethod: a.irrigation || null,
    rings,
  };
}

// Upsert Agworld fields into the store, matched on agworldId. Never deletes local fields.
export async function syncFields(store, client, seasonId) {
  const incoming = await client.fieldsForSeason(seasonId);
  const existing = await store.list('fields');
  const byAgworld = new Map(existing.filter((f) => f.agworldId).map((f) => [f.agworldId, f]));
  let created = 0;
  let updated = 0;
  for (const f of incoming) {
    const prior = byAgworld.get(f.agworldId);
    if (prior) {
      // keep locally drawn outlines if Agworld has none
      await store.update('fields', prior.id, { ...f, rings: f.rings.length ? f.rings : prior.rings, syncedAt: new Date().toISOString() });
      updated++;
    } else {
      await store.insert('fields', { ...f, syncedAt: new Date().toISOString() });
      created++;
    }
  }
  return { created, updated, total: incoming.length };
}
