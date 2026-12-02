'use client';
import { useState, useTransition } from 'react';
import { kmzToKml, parseKml } from '../../../lib/map/kml.js';
import { shapesFromGeoJson } from '../../../lib/map/geo.js';
import { importMapAction } from './actions.js';

// Reads Google My Maps / Earth (KML, KMZ) or GeoJSON in the browser, then saves the shapes.
export default function MapImport() {
  const [msg, setMsg] = useState(null);
  const [pending, start] = useTransition();

  async function read(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith('.kmz')) return parseKml(await kmzToKml(await file.arrayBuffer()));
    if (name.endsWith('.kml')) return parseKml(await file.text());
    if (name.endsWith('.geojson') || name.endsWith('.json')) {
      const shapes = shapesFromGeoJson(await file.text(), file.name.replace(/\.\w+$/, ''));
      return { fields: shapes.map((s) => ({ name: s.name, farm: s.properties?.farm || null, rings: s.rings })), points: [] };
    }
    throw new Error('Use a .kml, .kmz or .geojson file.');
  }

  function onFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setMsg(null);
    start(async () => {
      try {
        const parsed = await read(file);
        const r = await importMapAction(parsed);
        setMsg({ ok: true, text: `${r.created} new field(s), ${r.updated} updated, ${r.pins} pin(s) from ${file.name}.` });
      } catch (err) {
        setMsg({ ok: false, text: err.message || 'Couldn’t read that file.' });
      }
      e.target.value = '';
    });
  }

  return (
    <div>
      <label className="f">
        Import outlines (KML / KMZ from Google My Maps or Earth, or GeoJSON)
        <input type="file" accept=".kml,.kmz,.geojson,.json" onChange={onFile} disabled={pending} />
      </label>
      {pending && <p className="sub">Reading…</p>}
      {msg && <div className={`notice ${msg.ok ? 'ok' : 'err'}`}>{msg.text}</div>}
    </div>
  );
}
