// Pure price math (ported from AIO priceMath.js / bidLinks.js). No storage, no React.
import { COMMIT_FACTOR, UNITS } from './bid-format.js';

// gallons / pounds per unit
const VOL = { gal: 1, qt: 0.25, pt: 0.125, floz: 1 / 128 };
const WT = { ton: 2000, lb: 1, oz: 1 / 16 };

export const familyOf = (u) => (u in VOL ? 'vol' : u in WT ? 'wt' : u ? 'other' : '');
export const baseUnitOf = (fam) => (fam === 'vol' ? 'gal' : fam === 'wt' ? 'lb' : null);

export function num(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(String(v).replace(/[$,\s%]/g, ''));
  return Number.isFinite(n) ? n : null;
}

export function normUnit(u) {
  const s = String(u || '')
    .trim()
    .toLowerCase();
  const alias = {
    'fl oz': 'floz',
    gallon: 'gal',
    gallons: 'gal',
    lbs: 'lb',
    pound: 'lb',
    pounds: 'lb',
    tons: 'ton',
    ea: 'each',
    ac: 'acre',
    acres: 'acre',
  };
  const v = alias[s] || s;
  return UNITS.includes(v) ? v : null;
}

// How many base units (gal or lb) one `unit` is for a product of family `fam`.
export function toBase(unit, fam) {
  if (fam === 'vol') return unit === 'oz' ? VOL.floz : (VOL[unit] ?? null);
  if (fam === 'wt') return WT[unit] ?? null;
  return unit ? 1 : null;
}

export function convert(qty, from, to) {
  if (qty === null || qty === undefined) return null;
  if (from === to) return qty;
  if (VOL[from] !== undefined && VOL[to] !== undefined) return (qty * VOL[from]) / VOL[to];
  if (WT[from] !== undefined && WT[to] !== undefined) return (qty * WT[from]) / WT[to];
  return null;
}

// Volume still to buy: need - on hand (never negative). null when no need is entered.
export function forecastOf(line) {
  const need = num(line.volume);
  if (need === null) return null;
  return Math.round(Math.max(0, need - (num(line.onHand) || 0)) * 10) / 10;
}

// Volume committed on award: the line's own commit number, else forecast x 95%.
export function commitOf(line, factor = COMMIT_FACTOR) {
  const own = num(line.commit);
  if (own !== null) return own;
  const f = forecastOf(line);
  return f === null ? null : Math.round(f * factor * 10) / 10;
}

// A quote's price per base unit (gal or lb), before and after discount.
export function quoteMath(quote, fam) {
  const f = fam || familyOf(quote.unit);
  const per = toBase(quote.unit, f);
  const base = quote.price !== null && quote.price !== undefined && per ? quote.price / per : null;
  const net = base !== null ? base * (1 - (quote.discount || 0)) : null;
  return { fam: f, baseUnit: baseUnitOf(f), base, net };
}

// Estimated dollars for a committed volume, priced in the vendor's own unit.
export function awardEstimate(volume, volumeUnit, quote) {
  const qty = convert(volume, volumeUnit, quote.unit);
  if (qty === null || quote.price === null || quote.price === undefined) return null;
  return Math.round(qty * quote.price * (1 - (quote.discount || 0)) * 100) / 100;
}

// Every quote for one line, normalised to the line's base unit, cheapest first.
export function compareQuotes(quotes, line) {
  const fam = familyOf(line.volUnit);
  return quotes.map((q) => ({ ...q, ...quoteMath(q, fam) })).sort((a, b) => (a.net ?? Infinity) - (b.net ?? Infinity));
}

export const fmt$ = (n, d = 2) =>
  n === null || n === undefined || !Number.isFinite(n)
    ? '—'
    : `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`;

// Today's date (YYYY-MM-DD) in the farm's time zone, for due-date checks.
export function todayIn(timeZone, now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
}

export function isRoundOpen(round, today) {
  if (round.status === 'closed') return false;
  if (round.due && today > round.due) return false;
  return true;
}

function csvCell(value) {
  const s = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // no spreadsheet formulas from vendor text
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows) {
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}
