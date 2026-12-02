'use client';
import { useEffect, useRef } from 'react';
import 'leaflet/dist/leaflet.css';
import { circleRing, cropColor, pinInfo } from '../../../lib/map/geo.js';

const BASEMAPS = {
  'esri-imagery': {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagery © Esri',
  },
  osm: { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap contributors' },
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export default function MapView({ fields, points, pivots, center, zoom, basemap }) {
  const el = useRef(null);
  useEffect(() => {
    let map;
    let cancelled = false;
    import('leaflet').then(({ default: L }) => {
      if (cancelled || !el.current) return;
      map = L.map(el.current).setView(center, zoom);
      const bm = BASEMAPS[basemap] || BASEMAPS['esri-imagery'];
      L.tileLayer(bm.url, { attribution: bm.attribution, maxZoom: 19 }).addTo(map);
      const group = L.featureGroup().addTo(map);
      for (const f of fields) {
        const latlngs = f.rings.map((r) => r.pts.map(([lng, lat]) => [lat, lng]));
        if (!latlngs.length) continue;
        L.polygon(latlngs, { color: '#fff', weight: 1, fillColor: cropColor(f.crop), fillOpacity: 0.45 })
          .bindPopup(`<b>${esc(f.name)}</b><br>${esc(f.farm || '')}<br>${esc(f.crop || 'No crop')} · ${f.acres ?? '?'} ac`)
          .bindTooltip(esc(f.name), { permanent: false })
          .addTo(group);
      }
      for (const p of pivots) {
        if (!p.center || !p.lengthFt) continue;
        const ring = circleRing(p.center, p.lengthFt).map(([lng, lat]) => [lat, lng]);
        L.polygon(ring, { color: '#4d9df2', weight: 2, fill: false, dashArray: '4 4' }).bindTooltip(esc(p.name)).addTo(group);
      }
      for (const pt of points) {
        const info = pinInfo(pt.type);
        const icon = L.divIcon({
          className: '',
          html: `<div style="background:${info.color};color:#fff;border-radius:50%;width:26px;height:26px;display:grid;place-items:center;border:2px solid #fff;font-size:14px">${info.icon}</div>`,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        });
        L.marker([pt.lat, pt.lng], { icon })
          .bindPopup(`<b>${esc(pt.name)}</b><br>${esc(pt.type)}${pt.notes ? `<br>${esc(pt.notes)}` : ''}`)
          .addTo(group);
      }
      if (group.getLayers().length) map.fitBounds(group.getBounds().pad(0.05));
    });
    return () => {
      cancelled = true;
      if (map) map.remove();
    };
  }, [fields, points, pivots, center, zoom, basemap]);
  return <div ref={el} className="map" role="region" aria-label="Farm map" />;
}
