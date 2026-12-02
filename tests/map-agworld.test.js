import { describe, expect, it } from 'vitest';
import { circleRing, ringAcres, shapeAcres, shapesFromGeoJson, toGeoJson } from '../lib/map/geo.js';
import { cleanPin, importMap } from '../lib/map/service.js';
import { createAgworldClient, parseAreaToAcres, syncFields } from '../lib/agworld/client.js';
import { createMemoryStore } from '../lib/storage/memory.js';

// ~ a half-mile square (160 ac) near 43°N
const sq = (x = -114, y = 43) => [
  [x, y],
  [x + 0.00989, y],
  [x + 0.00989, y + 0.00723],
  [x, y + 0.00723],
];

describe('map geometry', () => {
  it('computes acres', () => {
    expect(ringAcres(sq())).toBeGreaterThan(155);
    expect(ringAcres(sq())).toBeLessThan(165);
    expect(shapeAcres([{ pts: sq() }, { pts: sq(), hole: true }])).toBe(0);
  });
  it('draws a pivot circle of the right size', () => {
    const ring = circleRing([-114, 43], 1300, 180);
    expect(ringAcres(ring)).toBeCloseTo((Math.PI * 1300 * 1300) / 43560, -1);
  });
  it('reads and writes GeoJSON', () => {
    const fc = {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: { name: 'North 40' }, geometry: { type: 'Polygon', coordinates: [[...sq(), sq()[0]]] } }],
    };
    const shapes = shapesFromGeoJson(fc);
    expect(shapes).toHaveLength(1);
    expect(shapes[0].name).toBe('North 40');
    const out = toGeoJson([{ id: '1', name: 'North 40', rings: shapes[0].rings }]);
    expect(out.features[0].geometry.type).toBe('Polygon');
    expect(out.features[0].geometry.coordinates[0].at(-1)).toEqual(out.features[0].geometry.coordinates[0][0]);
    expect(shapesFromGeoJson('not json')).toEqual([]);
    expect(shapesFromGeoJson(null)).toEqual([]);
  });
  it('imports without duplicating on re-import', async () => {
    const store = createMemoryStore();
    const payload = {
      fields: [
        { name: 'A', farm: 'Home', rings: [{ pts: sq() }] },
        { name: 'bad', rings: [{ pts: [[999, 999]] }] },
      ],
      points: [{ name: 'Main shop', type: 'Shop', lat: 43, lng: -114 }],
    };
    expect(await importMap(store, payload)).toEqual({ created: 1, updated: 0, pins: 1 });
    expect(await importMap(store, { fields: payload.fields })).toEqual({ created: 0, updated: 1, pins: 0 });
    expect((await store.list('fields'))[0].acres).toBeGreaterThan(155);
    expect(() => cleanPin({ lat: 'x', lng: 1 })).toThrow();
    expect(cleanPin({ lat: 1, lng: 2, type: 'Spaceport' }).type).toBe('Other');
  });
});

describe('Agworld', () => {
  it('parses area strings', () => {
    expect(parseAreaToAcres('34 acre')).toBe(34);
    expect(parseAreaToAcres('10 ha')).toBe(24.7);
    expect(parseAreaToAcres(null)).toBeNull();
  });
  it('syncs fields with the Api-Token header and keeps local outlines', async () => {
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push([url, opts.headers['Api-Token']]);
      if (url.includes('/seasons')) return { ok: true, json: async () => ({ data: [{ id: 9, attributes: { name: '2027' } }] }) };
      return {
        ok: true,
        json: async () => ({
          data: [
            {
              id: 101,
              attributes: {
                name: 'Field 1',
                farm_id: 5,
                area: '120 acre',
                crop_name: 'Potato',
                crops: [{ crop_name: 'Potato', variety_name: 'Burbank' }],
                planting_date: '2027-04-20',
                boundary: { type: 'Polygon', coordinates: [[...sq(), sq()[0]]] },
              },
            },
            { id: 102, attributes: { name: 'Field 2', farm_id: 5, area: '80 acre', boundary: null } },
          ],
          included: [{ type: 'farms', id: '5', attributes: { name: 'Home Farm' } }],
        }),
      };
    };
    const client = createAgworldClient({ env: { AGWORLD_API_TOKEN: 'tkn' }, fetchImpl });
    expect((await client.testConnection()).ok).toBe(true);
    const store = createMemoryStore();
    const local = await store.insert('fields', { name: 'Field 2', agworldId: '102', rings: [{ pts: sq(-113) }] });
    const r = await syncFields(store, client, '9');
    expect(r).toEqual({ created: 1, updated: 1, total: 2 });
    expect(calls[1][0]).toBe('https://us.agworld.co/user_api/v1/fields?page%5Bnumber%5D=1&page%5Bsize%5D=100&season_id=9&include=farm');
    expect(calls.every((c) => c[1] === 'tkn')).toBe(true);
    const f1 = (await store.list('fields', { where: { agworldId: '101' } }))[0];
    expect(f1).toMatchObject({
      name: 'Field 1',
      farm: 'Home Farm',
      crop: 'Potato',
      variety: 'Burbank',
      plantDate: '2027-04-20',
      acres: 120,
    });
    expect((await store.get('fields', local.id)).rings).toHaveLength(1);
  });
  it('needs a token', async () => {
    await expect(createAgworldClient({ env: {} }).seasons()).rejects.toThrow(/AGWORLD_API_TOKEN/);
  });
});
