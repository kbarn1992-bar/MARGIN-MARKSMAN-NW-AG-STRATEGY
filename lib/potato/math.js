// Potato storage math, ported from AIO PotatoStorage.jsx. Pure functions, no storage.
//
// A bay (cellar) has numbered ventilation pipes. Each field/lot stored in the bay owns a set of
// pipe numbers. Every owned pipe starts full; pipe logs flip pipes empty ("haul") or full again
// ("fill"), replayed in date order. Estimated cwt = full pipes × cwt per pipe (scaled for a 9'
// pile). A measured (weighed) cwt, when entered, replaces the estimate. Logged loads out are the
// actual weights hauled; shrink = estimated run out − logged loads, worked out for the whole bay.

export const PILE_HEIGHTS = [18, 9];
export const DEFAULT_CHECKLIST = [
  'Fans running',
  'Doors / curtains sealed',
  'Signs of rot or pests',
  'Condensation / humidity ok',
  'Temperature within target',
];
export const DEFAULT_TEMP_TARGETS = { curingDays: 30, targetDeltaF: 1.5, tightBelowF: 0.5, wideAboveF: 3, wideCuringAboveF: 7 };

const round = (n, d = 0) => Math.round(n * 10 ** d) / 10 ** d;

// "1-26, 30, 32–35" -> [{from:1,to:26},{from:30,to:30},{from:32,to:35}]; null if unreadable.
export function parseRanges(text) {
  const parts = String(text || '')
    .replace(/\s*(?:[-–—]|\bto\b)\s*/gi, '-')
    .split(/[,;\s]+/)
    .filter(Boolean);
  if (!parts.length) return [];
  const out = [];
  for (const p of parts) {
    const m = p.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) return null;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (a < 1 || b < 1 || a > 5000 || b > 5000) return null; // no bay has more pipes than this
    out.push({ from: Math.min(a, b), to: Math.max(a, b) });
  }
  return out;
}

export function pipeSet(ranges) {
  const set = new Set();
  for (const { from, to } of ranges || []) for (let p = Number(from); p <= Number(to); p++) set.add(p);
  return set;
}

export function formatRanges(ranges) {
  if (!ranges?.length) return '—';
  return ranges.map(({ from, to }) => (from === to ? `${from}` : `${from}–${to}`)).join(', ');
}

export function rangesFit(ranges, pipeCount) {
  if (!pipeCount) return true;
  return (ranges || []).every(({ from, to }) => from >= 1 && to <= pipeCount);
}

export const pileRatio = (bay) => (Number(bay?.pileHeight) || 18) / 18;

const byDate = (a, b) =>
  String(a.date || '').localeCompare(String(b.date || '')) || String(a.createdAt || '').localeCompare(String(b.createdAt || ''));

export function lotStats(bay, lot, pipeLogs = []) {
  const footprint = pipeSet(lot.pipeRanges);
  const pipeCount = footprint.size;
  const full = new Map([...footprint].map((p) => [p, true]));
  const logs = pipeLogs.filter((l) => l.lotId === lot.id).sort(byDate);
  for (const log of logs) for (const p of pipeSet(log.ranges)) if (full.has(p)) full.set(p, log.type === 'fill');
  const pipesFull = [...full.values()].filter(Boolean).length;
  const pipesEmpty = pipeCount - pipesFull;
  const cwtPerPipe = (Number(lot.cwtPerPipe) || Number(bay.cwtPerPipe) || 0) * pileRatio(bay);
  const capacityCwt = pipeCount * cwtPerPipe;
  const measured = lot.measuredCwt !== null && lot.measuredCwt !== undefined && lot.measuredCwt !== '' ? Number(lot.measuredCwt) : null;
  const baseCwt = measured ?? capacityCwt;
  const runOut = measured !== null ? (pipeCount ? measured * (pipesEmpty / pipeCount) : 0) : pipesEmpty * cwtPerPipe;
  const currentCwt = measured !== null ? Math.max(0, measured - runOut) : pipesFull * cwtPerPipe;
  return {
    pipeCount,
    pipesFull,
    pipesEmpty,
    cwtPerPipe,
    capacityCwt,
    measuredCwt: measured,
    baseCwt,
    runOut,
    currentCwt,
    fillPct: capacityCwt > 0 ? Math.min(1, currentCwt / capacityCwt) : 0,
    lastLog: logs.length ? logs[logs.length - 1].date : null,
  };
}

export function bayStats(bay, lots = [], pipeLogs = [], loads = []) {
  const lotsById = {};
  let currentCwt = 0;
  let lotCapacity = 0;
  let runOut = 0;
  let baseCwt = 0;
  for (const lot of lots) {
    const s = lotStats(bay, lot, pipeLogs);
    lotsById[lot.id] = s;
    currentCwt += s.currentCwt;
    lotCapacity += s.capacityCwt;
    runOut += s.runOut;
    baseCwt += s.baseCwt;
  }
  const capacityCwt = Number(bay.pipeCount) && Number(bay.cwtPerPipe) ? bay.pipeCount * bay.cwtPerPipe * pileRatio(bay) : lotCapacity;
  const loggedOut = loads.reduce((s, l) => s + (Number(l.cwt) || 0), 0);
  const hasShrink = loggedOut > 0;
  const shrinkCwt = hasShrink ? runOut - loggedOut : 0;
  return {
    lots: lotsById,
    currentCwt,
    capacityCwt,
    fillPct: capacityCwt > 0 ? Math.min(1, currentCwt / capacityCwt) : 0,
    runOut,
    loggedOut,
    baseCwt,
    hasShrink,
    shrinkCwt,
    shrinkPct: hasShrink && baseCwt > 0 ? shrinkCwt / baseCwt : null,
  };
}

export function daysSince(fromIso, onIso) {
  if (!fromIso || !onIso) return null;
  return Math.round((new Date(onIso) - new Date(fromIso)) / 86400000);
}

// Top-minus-bottom pile temperature (°F) status, with a looser band while the pile is curing.
export function deltaStatus(delta, daysIn, targets = DEFAULT_TEMP_TARGETS) {
  if (delta === null || delta === undefined) return null;
  const t = { ...DEFAULT_TEMP_TARGETS, ...targets };
  const abs = Math.abs(delta);
  if (daysIn !== null && daysIn !== undefined && daysIn >= 0 && daysIn <= t.curingDays) {
    return abs > t.wideCuringAboveF
      ? { level: 'wide', note: 'wide even for curing, worth a check' }
      : { level: 'ok', note: 'normal while curing' };
  }
  if (abs < t.tightBelowF) return { level: 'tight', note: 'tighter than target, check airflow' };
  if (abs > t.wideAboveF) return { level: 'wide', note: 'wider than target, worth a check' };
  return { level: 'ok', note: `within range (target about ${t.targetDeltaF}°F)` };
}

// Per-day average Top and Bottom readings and their difference (from any pipes in the bay).
export function daySeries(temps = []) {
  const days = new Map();
  for (const r of temps) {
    const d = days.get(r.date) || { top: [], bottom: [] };
    (r.position === 'Top' ? d.top : d.bottom).push(Number(r.temp));
    days.set(r.date, d);
  }
  const avg = (a) => (a.length ? round(a.reduce((s, v) => s + v, 0) / a.length, 1) : null);
  return [...days.entries()]
    .map(([date, d]) => {
      const top = avg(d.top);
      const bottom = avg(d.bottom);
      return {
        date,
        top,
        bottom,
        delta: top !== null && bottom !== null ? round(top - bottom, 1) : null,
        readings: d.top.length + d.bottom.length,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function latestByPipe(temps = []) {
  const map = new Map();
  for (const r of temps) {
    const rec = map.get(r.pipe) || {};
    const key = r.position === 'Top' ? 'top' : 'bottom';
    if (!rec[key] || rec[key].date <= r.date) rec[key] = { temp: Number(r.temp), date: r.date };
    map.set(r.pipe, rec);
  }
  return [...map.entries()]
    .map(([pipe, rec]) => ({
      pipe,
      top: rec.top || null,
      bottom: rec.bottom || null,
      delta: rec.top && rec.bottom ? round(rec.top.temp - rec.bottom.temp, 1) : null,
    }))
    .sort((a, b) => a.pipe - b.pipe);
}

// Current cwt grouped by a lot field (variety or customer) across every bay.
export function inventoryBy(key, bays) {
  const out = new Map();
  for (const { lots, stats } of bays) {
    for (const lot of lots) {
      const name = lot[key] || 'Unassigned';
      const s = stats.lots[lot.id];
      const row = out.get(name) || { name, currentCwt: 0, baseCwt: 0, lots: 0 };
      row.currentCwt += s.currentCwt;
      row.baseCwt += s.baseCwt;
      row.lots += 1;
      out.set(name, row);
    }
  }
  return [...out.values()].sort((a, b) => b.currentCwt - a.currentCwt);
}

export const cwt = (n) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : Math.round(n).toLocaleString('en-US'));
export const pct = (n, d = 0) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : `${(n * 100).toFixed(d)}%`);
