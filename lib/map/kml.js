// KML / KMZ import (Google My Maps / Google Earth exports), ported from AIO mapMath.js.
// Runs in the browser: uses DOMParser and DecompressionStream.
import { pointType, simplify } from './geo.js';

export async function kmzToKml(buf) {
  const v = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('That doesn’t look like a KMZ file.');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const entries = [];
  for (let n = 0; n < count; n++) {
    const method = v.getUint16(p + 10, true);
    const csize = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extra = v.getUint16(p + 30, true);
    const comment = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    entries.push({ name: dec.decode(new Uint8Array(buf, p + 46, nameLen)), method, csize, local });
    p += 46 + nameLen + extra + comment;
  }
  const e = entries.find((x) => /doc\.kml$/i.test(x.name)) || entries.find((x) => /\.kml$/i.test(x.name));
  if (!e) throw new Error('No .kml inside that KMZ.');
  const start = e.local + 30 + v.getUint16(e.local + 26, true) + v.getUint16(e.local + 28, true);
  const data = new Uint8Array(buf, start, e.csize);
  if (e.method === 0) return dec.decode(data);
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser can’t open KMZ files — export as KML instead.');
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}

const cleanFarm = (f) =>
  String(f || '')
    .replace(/\s+FARM$/i, '')
    .trim() || 'Unassigned';

// -> { fields: [{ name, farm, rings: [{ pts, hole }] }], points: [{ name, farm, lat, lng, type }] }
export function parseKml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Couldn’t read that KML file.');
  const coords = (el) =>
    el
      ? el.textContent
          .trim()
          .split(/\s+/)
          .map((t) => t.split(',').map(Number))
          .filter((a) => Number.isFinite(a[0]) && Number.isFinite(a[1]))
          .map((a) => [a[0], a[1]])
      : [];
  const kids = (el, tag) => Array.from(el.children || []).filter((c) => c.localName === tag);
  const first = (el, tag) => el.getElementsByTagNameNS('*', tag)[0] || null;
  const fields = [];
  const points = [];
  const walk = (el, farm) => {
    for (const ch of Array.from(el.children || [])) {
      if (ch.localName === 'Folder' || ch.localName === 'Document') {
        const nm = kids(ch, 'name')[0];
        walk(ch, ch.localName === 'Folder' && nm ? nm.textContent.trim() : farm);
      } else if (ch.localName === 'Placemark') {
        const name = ((kids(ch, 'name')[0] || {}).textContent || '').trim();
        const polys = Array.from(ch.getElementsByTagNameNS('*', 'Polygon'));
        if (polys.length) {
          const rings = [];
          polys.forEach((pg) => {
            const o = simplify(coords(first(first(pg, 'outerBoundaryIs') || pg, 'coordinates')));
            if (o.length >= 3) rings.push({ pts: o });
            Array.from(pg.getElementsByTagNameNS('*', 'innerBoundaryIs')).forEach((ib) => {
              const h = simplify(coords(first(ib, 'coordinates')));
              if (h.length >= 3) rings.push({ pts: h, hole: true });
            });
          });
          if (rings.length) fields.push({ name: name || 'Unnamed', farm: cleanFarm(farm), rings });
          continue;
        }
        const pt = first(ch, 'Point');
        if (pt) {
          const c = coords(first(pt, 'coordinates'))[0];
          if (c) points.push({ name: name || 'Unnamed', farm: cleanFarm(farm), lng: c[0], lat: c[1], type: pointType(name) });
        }
      }
    }
  };
  walk(doc.documentElement, '');
  return { fields, points };
}
