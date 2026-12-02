// Potato storage records: sites → bays (cellars) → lots (fields stored in a bay), plus pipe logs,
// loads out, pile temperatures, storage checks and sprout-inhibitor treatments.
import { PILE_HEIGHTS, bayStats, daySeries, formatRanges, parseRanges, pipeSet, rangesFit } from './math.js';

export class PotatoError extends Error {}

const text = (v, max = 120) =>
  String(v ?? '')
    .trim()
    .slice(0, max);
const isoDate = (v, label = 'Date') => {
  const s = text(v, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new PotatoError(`${label} needs a date.`);
  return s;
};
const optDate = (v) => (text(v) ? isoDate(v) : '');
const number = (v, label, { min = 0, optional = false } = {}) => {
  const s = text(v).replace(/[,\s]/g, '');
  if (s === '') {
    if (optional) return null;
    throw new PotatoError(`${label} needs a number.`);
  }
  const n = Number(s);
  if (!Number.isFinite(n) || n < min) throw new PotatoError(`${label} needs a number of at least ${min}.`);
  return n;
};
const ranges = (v, label = 'Pipes') => {
  const r = parseRanges(v);
  if (!r) throw new PotatoError(`${label}: use pipe numbers like 1-26, 30, 32-35.`);
  return r;
};

async function mustGet(store, c, id, what) {
  const row = id ? await store.get(c, String(id)) : null;
  if (!row) throw new PotatoError(`That ${what} no longer exists.`);
  return row;
}

async function upsert(store, c, id, data) {
  return id ? store.update(c, String(id), data) : store.insert(c, data);
}

export async function saveSite(store, input) {
  const name = text(input.name, 80);
  if (!name) throw new PotatoError('Give the storage site a name.');
  return upsert(store, 'storageSites', input.id, { name, address: text(input.address, 200) });
}

export async function saveBay(store, input) {
  await mustGet(store, 'storageSites', input.siteId, 'site');
  const name = text(input.name, 80);
  if (!name) throw new PotatoError('Give the bay a name.');
  const pileHeight = Number(input.pileHeight) || 18;
  if (!PILE_HEIGHTS.includes(pileHeight)) throw new PotatoError('Pile height is 18 or 9 ft.');
  const pipeCount = number(input.pipeCount, 'Pipe count', { min: 1, optional: true });
  if (pipeCount !== null && pipeCount > 5000) throw new PotatoError('Pipe count looks too big.');
  return upsert(store, 'storageBays', input.id, {
    siteId: String(input.siteId),
    name,
    building: text(input.building, 80),
    pipeCount,
    cwtPerPipe: number(input.cwtPerPipe, 'Cwt per pipe', { optional: true }),
    pileHeight,
    fillDate: optDate(input.fillDate),
    season: text(input.season, 20),
  });
}

export async function saveLot(store, input) {
  const bay = await mustGet(store, 'storageBays', input.bayId, 'bay');
  const name = text(input.name, 80);
  if (!name) throw new PotatoError('Give the field or lot a name.');
  const pipeRanges = ranges(input.pipes);
  if (!pipeRanges.length) throw new PotatoError('Which pipes does this field fill? For example 1-26.');
  if (!rangesFit(pipeRanges, bay.pipeCount)) throw new PotatoError(`${bay.name} only has pipes 1 to ${bay.pipeCount}.`);
  const mine = pipeSet(pipeRanges);
  for (const other of await store.list('storageLots', { where: { bayId: bay.id } })) {
    if (other.id === input.id) continue;
    const clash = [...pipeSet(other.pipeRanges)].filter((p) => mine.has(p));
    if (clash.length)
      throw new PotatoError(`Pipes ${clash.slice(0, 5).join(', ')}${clash.length > 5 ? '…' : ''} already belong to ${other.name}.`);
  }
  return upsert(store, 'storageLots', input.id, {
    bayId: bay.id,
    name,
    variety: text(input.variety, 60),
    customer: text(input.customer, 60),
    pipeRanges,
    cwtPerPipe: number(input.cwtPerPipe, 'Cwt per pipe', { optional: true }),
    measuredCwt: number(input.measuredCwt, 'Measured cwt', { optional: true }),
  });
}

export async function logPipes(store, input) {
  const lot = await mustGet(store, 'storageLots', input.lotId, 'field');
  const r = ranges(input.pipes);
  if (!r.length) throw new PotatoError('Which pipes? For example 1-5.');
  const own = pipeSet(lot.pipeRanges);
  const outside = [...pipeSet(r)].filter((p) => !own.has(p));
  if (outside.length)
    throw new PotatoError(`${lot.name} covers pipes ${formatRanges(lot.pipeRanges)}; ${outside.slice(0, 5).join(', ')} aren’t in it.`);
  const type = input.type === 'fill' ? 'fill' : 'haul';
  return store.insert('storagePipeLogs', {
    bayId: lot.bayId,
    lotId: lot.id,
    date: isoDate(input.date),
    type,
    ranges: r,
    note: text(input.note, 200),
  });
}

export async function addLoad(store, input) {
  const bay = await mustGet(store, 'storageBays', input.bayId, 'bay');
  return store.insert('storageLoads', {
    bayId: bay.id,
    date: isoDate(input.date),
    dest: text(input.dest, 80),
    ticket: text(input.ticket, 40),
    cwt: number(input.cwt, 'Load cwt', { min: 0.01 }),
  });
}

export async function addTemp(store, input) {
  const bay = await mustGet(store, 'storageBays', input.bayId, 'bay');
  const pipe = number(input.pipe, 'Pipe #', { min: 1 });
  if (bay.pipeCount && pipe > bay.pipeCount) throw new PotatoError(`${bay.name} only has pipes 1 to ${bay.pipeCount}.`);
  const temp = number(input.temp, 'Temperature', { min: -40 });
  if (temp > 120) throw new PotatoError('That temperature looks wrong (°F).');
  return store.insert('storageTemps', {
    bayId: bay.id,
    date: isoDate(input.date),
    pipe,
    position: input.position === 'Bottom' ? 'Bottom' : 'Top',
    temp,
  });
}

export async function addCheck(store, input, checklist) {
  const bay = await mustGet(store, 'storageBays', input.bayId, 'bay');
  const results = {};
  for (const item of checklist) {
    const v = input.results?.[item];
    if (v === 'ok' || v === 'issue') results[item] = v;
  }
  return store.insert('storageChecks', {
    bayId: bay.id,
    date: isoDate(input.date),
    inspector: text(input.inspector, 60),
    results,
    notes: text(input.notes, 1000),
  });
}

export async function addTreatment(store, input) {
  const bay = await mustGet(store, 'storageBays', input.bayId, 'bay');
  const product = text(input.product, 60);
  if (!product) throw new PotatoError('Which product was applied?');
  let lotId = '';
  if (input.lotId) lotId = (await mustGet(store, 'storageLots', input.lotId, 'field')).id;
  const view = await bayView(store, bay.id);
  const cwtTreated = lotId ? view.stats.lots[lotId]?.currentCwt : view.stats.currentCwt;
  return store.insert('storageTreatments', {
    bayId: bay.id,
    lotId,
    date: isoDate(input.date),
    product,
    rate: text(input.rate, 20),
    rateUnit: text(input.rateUnit, 20),
    applicator: text(input.applicator, 60),
    cwtTreated: Math.round(cwtTreated || 0),
    notes: text(input.notes, 500),
  });
}

const ENTRY_COLLECTIONS = ['storagePipeLogs', 'storageLoads', 'storageTemps', 'storageChecks', 'storageTreatments'];
export async function removeEntry(store, collection, id) {
  if (!ENTRY_COLLECTIONS.includes(collection)) throw new PotatoError('Can’t remove that.');
  return store.remove(collection, String(id));
}

export async function removeLot(store, id) {
  const lot = await mustGet(store, 'storageLots', id, 'field');
  for (const log of await store.list('storagePipeLogs', { where: { lotId: lot.id } })) await store.remove('storagePipeLogs', log.id);
  return store.remove('storageLots', lot.id);
}

export async function removeBay(store, id) {
  const bay = await mustGet(store, 'storageBays', id, 'bay');
  if ((await store.list('storageLots', { where: { bayId: bay.id } })).length)
    throw new PotatoError(`Remove the fields in ${bay.name} first.`);
  for (const c of ENTRY_COLLECTIONS) for (const row of await store.list(c, { where: { bayId: bay.id } })) await store.remove(c, row.id);
  return store.remove('storageBays', bay.id);
}

export async function removeSite(store, id) {
  const site = await mustGet(store, 'storageSites', id, 'site');
  if ((await store.list('storageBays', { where: { siteId: site.id } })).length)
    throw new PotatoError(`Remove the bays at ${site.name} first.`);
  return store.remove('storageSites', site.id);
}

const desc = (a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
const natural = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });

export async function bayView(store, bayId) {
  const bay = await mustGet(store, 'storageBays', bayId, 'bay');
  const where = { where: { bayId: bay.id } };
  const [site, lots, pipeLogs, loads, temps, checks, treatments] = await Promise.all([
    store.get('storageSites', bay.siteId),
    store.list('storageLots', where),
    store.list('storagePipeLogs', where),
    store.list('storageLoads', where),
    store.list('storageTemps', where),
    store.list('storageChecks', where),
    store.list('storageTreatments', where),
  ]);
  lots.sort((a, b) => (a.pipeRanges[0]?.from ?? 0) - (b.pipeRanges[0]?.from ?? 0));
  return {
    bay,
    site,
    lots,
    pipeLogs: pipeLogs.sort(desc),
    loads: loads.sort(desc),
    temps: temps.sort(desc),
    series: daySeries(temps),
    checks: checks.sort(desc),
    treatments: treatments.sort(desc),
    stats: bayStats(bay, lots, pipeLogs, loads),
  };
}

// Every site with its bays and their stats, for the summary page.
export async function yardView(store) {
  const [sites, bays, lots, pipeLogs, loads, temps, checks] = await Promise.all(
    ['storageSites', 'storageBays', 'storageLots', 'storagePipeLogs', 'storageLoads', 'storageTemps', 'storageChecks'].map((c) =>
      store.list(c),
    ),
  );
  const forBay = (rows, id) => rows.filter((r) => r.bayId === id);
  const bayRows = bays.sort(natural).map((bay) => {
    const bayLots = forBay(lots, bay.id);
    const series = daySeries(forBay(temps, bay.id));
    const lastDelta = [...series].reverse().find((r) => r.delta !== null) || null;
    const lastCheck = forBay(checks, bay.id).sort(desc)[0] || null;
    return {
      bay,
      lots: bayLots,
      stats: bayStats(bay, bayLots, forBay(pipeLogs, bay.id), forBay(loads, bay.id)),
      lastDelta,
      lastCheck,
    };
  });
  return {
    sites: sites.sort(natural).map((site) => ({ site, bays: bayRows.filter((b) => b.bay.siteId === site.id) })),
    bays: bayRows,
  };
}
