// Farm map geometry, ported from AIO mapMath.js. Rings are [[lng, lat], ...].
// Pure functions: no DOM, no storage, so they run on the server and in tests.

// Acres of a ring (local flat projection — plenty for a field).
export function ringAcres(ring) {
  if (!ring || ring.length < 3) return 0;
  const R = 6378137;
  const lat0 = ((ring.reduce((s, p) => s + p[1], 0) / ring.length) * Math.PI) / 180;
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    a +=
      ((x1 * Math.PI) / 180) * R * Math.cos(lat0) * (((y2 * Math.PI) / 180) * R) -
      ((x2 * Math.PI) / 180) * R * Math.cos(lat0) * (((y1 * Math.PI) / 180) * R);
  }
  return Math.abs(a) / 2 / 4046.8564;
}

// rings: [{ pts, hole? }]
export function shapeAcres(rings) {
  return Math.round(rings.reduce((s, r) => s + (r.hole ? -1 : 1) * ringAcres(r.pts || r), 0) * 10) / 10;
}

export function centroid(ring) {
  let x = 0;
  let y = 0;
  ring.forEach((p) => {
    x += p[0];
    y += p[1];
  });
  return [x / ring.length, y / ring.length];
}

// Douglas–Peucker, tolerance in degrees (~0.00002° ≈ 2 m).
export function simplify(pts, eps = 0.00002) {
  if (pts.length < 6) return pts;
  const d = ([x, y], [x1, y1], [x2, y2]) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    if (!dx && !dy) return Math.hypot(x - x1, y - y1);
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(x - x1 - t * dx, y - y1 - t * dy);
  };
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let idx = -1;
    let max = 0;
    for (let i = a + 1; i < b; i++) {
      const dd = d(pts[i], pts[a], pts[b]);
      if (dd > max) {
        max = dd;
        idx = i;
      }
    }
    if (max > eps && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

// A pivot circle from its center [lng, lat] and radius in feet.
export function circleRing(center, radiusFt, n = 72) {
  const [cx, cy] = center;
  const k = Math.cos((cy * Math.PI) / 180);
  const r = (radiusFt * 0.3048) / 111320; // feet -> degrees of latitude
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * 2 * Math.PI;
    out.push([cx + (r * Math.cos(t)) / k, cy + r * Math.sin(t)]);
  }
  return out;
}

// GeoJSON (Feature, FeatureCollection, Polygon, MultiPolygon, or an Agworld boundary string)
// -> [{ name, rings: [{ pts, hole }] , properties }]
export function shapesFromGeoJson(input, fallbackName = 'Field') {
  let g = input;
  if (typeof g === 'string') {
    try {
      g = JSON.parse(g);
    } catch {
      return [];
    }
  }
  if (!g || typeof g !== 'object') return [];
  if (g.type === 'FeatureCollection') return (g.features || []).flatMap((f, i) => shapesFromGeoJson(f, `${fallbackName} ${i + 1}`));
  const props = g.type === 'Feature' ? g.properties || {} : {};
  const geom = g.type === 'Feature' ? g.geometry : g;
  if (!geom || !Array.isArray(geom.coordinates)) return [];
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  const rings = [];
  polys.forEach((poly) =>
    (poly || []).forEach((ring, i) => {
      const pts = simplify(
        (ring || []).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])).map((p) => [p[0], p[1]]),
      );
      if (pts.length >= 3) rings.push({ pts, ...(i > 0 ? { hole: true } : {}) });
    }),
  );
  if (!rings.length) return [];
  return [{ name: String(props.name || props.Name || props.NAME || fallbackName).trim(), rings, properties: props }];
}

export function toGeoJson(fields) {
  return {
    type: 'FeatureCollection',
    features: fields
      .filter((f) => f.rings?.length)
      .map((f) => {
        const outers = f.rings.filter((r) => !r.hole).map((r) => [close(r.pts)]);
        const holes = f.rings.filter((r) => r.hole).map((r) => close(r.pts));
        if (holes.length && outers.length) outers[0].push(...holes);
        return {
          type: 'Feature',
          properties: { id: f.id, name: f.name, farm: f.farm || null, crop: f.crop || null, acres: f.acres ?? null },
          geometry: outers.length === 1 ? { type: 'Polygon', coordinates: outers[0] } : { type: 'MultiPolygon', coordinates: outers },
        };
      }),
  };
}
const close = (pts) => (pts.length && (pts[0][0] !== pts.at(-1)[0] || pts[0][1] !== pts.at(-1)[1]) ? [...pts, pts[0]] : pts);

// Pin types (AIO farm map). icon = what's drawn in the pin.
export const PIN_TYPES = [
  { type: 'Housing', color: '#2A6FD6', icon: '🏠' },
  { type: 'Fuel', color: '#D23B3B', icon: '⛽' },
  { type: 'Cellar', color: '#C17A3B', icon: '🥔' },
  { type: 'Shop', color: '#5B5F66', icon: '🔧' },
  { type: 'Office', color: '#7B4FC9', icon: '🏢' },
  { type: 'Scale', color: '#8C6D1F', icon: '⚖️' },
  { type: 'Pump', color: '#185FA5', icon: '💧' },
  { type: 'Jug drop', color: '#0F8C8C', icon: '🧴' },
  { type: 'Gate', color: '#6B8E23', icon: '🚧' },
  { type: 'Other', color: '#333333', icon: '📍' },
];
const POINT_TYPES = [
  [/CELLAR/i, 'Cellar'],
  [/SHOP/i, 'Shop'],
  [/FUEL/i, 'Fuel'],
  [/JUG DROP/i, 'Jug drop'],
  [/OFFICE/i, 'Office'],
  [/HOUSE|HOME|BUNK/i, 'Housing'],
  [/PUMP|WELL/i, 'Pump'],
  [/SCALE/i, 'Scale'],
  [/GATE/i, 'Gate'],
];
export const pinInfo = (type) => PIN_TYPES.find((t) => t.type === type) || PIN_TYPES.at(-1);
export const pointType = (name) => (POINT_TYPES.find(([re]) => re.test(name)) || [null, 'Other'])[1];

export const CROP_COLOR = {
  POTATO: '#795548',
  BEETS: '#097138',
  'SUGAR BEETS': '#097138',
  CORN: '#A52714',
  'SWEET CORN': '#E65100',
  HAY: '#9C27B0',
  ALFALFA: '#9C27B0',
  BARLEY: '#FFEA00',
  WHEAT: '#C0CA33',
  ONIONS: '#880E4F',
  BEANS: '#F48FB1',
  PEAS: '#7CB342',
  MINT: '#26A69A',
  OATS: '#AFB42B',
  FALLOW: '#8D8A7E',
};
export const cropColor = (c) => CROP_COLOR[String(c || '').toUpperCase()] || '#8D8A7E';
