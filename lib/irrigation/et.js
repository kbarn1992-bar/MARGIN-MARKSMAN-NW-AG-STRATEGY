// Crop water use (ET), ported from AIO etMath.js and made client-neutral.
//
//   crop ET for a day = reference ET for that day x crop factor (Kc) for that crop on that day
//
// AIO's curves were tuned to AgriMet's alfalfa reference (ETr). A client without an AgriMet
// station gets reference ET from Open-Meteo (free, no key), which is a grass reference (ETo);
// it is multiplied by `alfalfaToGrassRatio` (client config) to put it on the ETr scale. Calibrate
// that ratio against a local station before trusting season totals.
// Dates are ISO calendar days ("2027-07-04"), never clock times.

const DAY_MS = 86400000;
const toUtc = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
export const addDaysIso = (iso, n) => new Date(toUtc(iso) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetweenIso = (a, b) => Math.round((toUtc(b) - toUtc(a)) / DAY_MS);

export function mondayIso(iso) {
  const idx = (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDaysIso(iso, -idx);
}

export function normalizeIsoDate(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  const s = String(value).trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return real(+m[1], +m[2], +m[3]) ? `${m[1]}-${m[2]}-${m[3]}` : null;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (m) return real(+m[3], +m[1], +m[2]) ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
  return null;
}
function real(y, mo, d) {
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

// A curve is four straight-line stages: start Kc, rising to peak Kc at full cover, holding at
// peak for a share (`hold`) of the time from full cover to the end, then falling to end Kc.
// mode 'planting': timing = [plant month-day, days to full cover, days to end] templates.
// mode 'calendar': fixed month-day dates (established alfalfa, fall-planted grain).
// These are the AIO starting curves (tuned to AgriMet, southern Idaho). Review per client.
export const CURVES = {
  POTATO: {
    label: 'Potatoes',
    mode: 'planting',
    timing: [
      ['04-15', 71, 143],
      ['05-01', 65, 132],
      ['05-15', 61, 123],
    ],
    k0: 0.2,
    kp: 0.95,
    ke: 0.7,
    hold: 0.25,
  },
  SUGAR_BEET: {
    label: 'Sugar beets',
    mode: 'planting',
    timing: [
      ['04-05', 87, 173],
      ['04-10', 86, 174],
      ['04-15', 86, 173],
    ],
    k0: 0.15,
    kp: 0.95,
    ke: 0.7,
    hold: 0.25,
  },
  CORN: {
    label: 'Field corn',
    mode: 'planting',
    timing: [
      ['04-25', 76, 138],
      ['05-10', 71, 133],
    ],
    k0: 0.2,
    kp: 1.0,
    ke: 0.4,
    hold: 0.5,
  },
  SPRING_GRAIN: {
    label: 'Spring grain',
    mode: 'planting',
    timing: [
      ['03-15', 87, 127],
      ['04-01', 80, 122],
    ],
    k0: 0.25,
    kp: 1.1,
    ke: 0.1,
    hold: 0.75,
    approximate: true,
  },
  ALFALFA: {
    label: 'Alfalfa (season average)',
    mode: 'calendar',
    start: '03-05',
    full: '05-05',
    end: '10-10',
    k0: 0.3,
    kp: 0.9,
    ke: 0.7,
    hold: 0.5,
    approximate: true,
  },
  WINTER_GRAIN: {
    label: 'Winter grain',
    mode: 'calendar',
    start: '02-25',
    full: '05-10',
    end: '07-10',
    k0: 0.25,
    kp: 1.05,
    ke: 0.4,
    hold: 0.75,
    approximate: true,
  },
};

const CROP_TO_CURVE = {
  POTATO: 'POTATO',
  POTATOES: 'POTATO',
  'SUGAR BEET': 'SUGAR_BEET',
  'SUGAR BEETS': 'SUGAR_BEET',
  BEETS: 'SUGAR_BEET',
  CORN: 'CORN',
  'FIELD CORN': 'CORN',
  ALFALFA: 'ALFALFA',
  HAY: 'ALFALFA',
  'WINTER WHEAT': 'WINTER_GRAIN',
  'WHEAT - WINTER': 'WINTER_GRAIN',
  'BARLEY - WINTER': 'WINTER_GRAIN',
  RYE: 'WINTER_GRAIN',
  BARLEY: 'SPRING_GRAIN',
  'SPRING WHEAT': 'SPRING_GRAIN',
  'BARLEY - SPRING': 'SPRING_GRAIN',
};

export function curveKeyForCrop(cropName) {
  return (
    CROP_TO_CURVE[
      String(cropName || '')
        .toUpperCase()
        .trim()
    ] || null
  );
}

function timingFor(curve, plantDate) {
  const year = plantDate.slice(0, 4);
  const pts = curve.timing.map(([md, toFull, total]) => ({ at: daysBetweenIso(`${year}-01-01`, `${year}-${md}`), toFull, total }));
  const at = daysBetweenIso(`${year}-01-01`, plantDate);
  if (at <= pts[0].at) return pts[0];
  if (at >= pts[pts.length - 1].at) return pts[pts.length - 1];
  for (let i = 1; i < pts.length; i++) {
    if (at <= pts[i].at) {
      const a = pts[i - 1];
      const b = pts[i];
      const t = (at - a.at) / (b.at - a.at);
      return { toFull: Math.round(a.toFull + (b.toFull - a.toFull) * t), total: Math.round(a.total + (b.total - a.total) * t) };
    }
  }
  return pts[pts.length - 1];
}

function seasonDates(curve, plantDate, onDate) {
  if (curve.mode === 'planting') {
    if (!plantDate) return null;
    const t = timingFor(curve, plantDate);
    return { start: plantDate, full: addDaysIso(plantDate, t.toFull), end: addDaysIso(plantDate, t.total) };
  }
  const year = onDate.slice(0, 4);
  return { start: `${year}-${curve.start}`, full: `${year}-${curve.full}`, end: `${year}-${curve.end}` };
}

// Kc for one day, or null when the crop isn't growing that day or can't be placed.
export function kcOnDate(curveKey, plantDate, onDate) {
  const c = CURVES[curveKey];
  if (!c) return null;
  const s = seasonDates(c, normalizeIsoDate(plantDate), onDate);
  if (!s || onDate < s.start || onDate > s.end) return null;
  const hold = addDaysIso(s.full, Math.floor(daysBetweenIso(s.full, s.end) * c.hold));
  if (onDate <= s.full) return c.k0 + ((c.kp - c.k0) * daysBetweenIso(s.start, onDate)) / Math.max(1, daysBetweenIso(s.start, s.full));
  if (onDate <= hold) return c.kp;
  return c.kp + ((c.ke - c.kp) * daysBetweenIso(hold, onDate)) / Math.max(1, daysBetweenIso(hold, s.end));
}

// Daily crop ET from reference days: [{ date, refEtIn, rainIn }] -> [{ date, kc, etIn, rainIn }]
export function cropEtDays({ cropName, plantDate, refDays, ratio = 1 }) {
  const curveKey = curveKeyForCrop(cropName);
  return refDays.map((d) => {
    const kc = curveKey ? kcOnDate(curveKey, plantDate, d.date) : null;
    const ref = typeof d.refEtIn === 'number' ? d.refEtIn * ratio : null;
    return {
      date: d.date,
      kc,
      etIn: kc !== null && ref !== null ? Math.round(kc * ref * 1000) / 1000 : 0,
      rainIn: d.rainIn || 0,
      source: d.source,
    };
  });
}

export function weeklyEt(days, weekStart) {
  const end = addDaysIso(weekStart, 6);
  const inWeek = days.filter((d) => d.date >= weekStart && d.date <= end);
  if (!inWeek.length) return null;
  return Math.round(inWeek.reduce((s, d) => s + (d.etIn || 0), 0) * 100) / 100;
}

// Scheduled inches as a share of the week's ET (AIO's colour bands):
// under 50% red, 50-80% yellow, 80-115% green, over 115% "split" (too much), else gray.
export const BANDS = { red: 0.5, yellow: 0.8, greenTop: 1.15 };
const MIN_ET = 0.05;
export function scheduledBand(scheduledInches, etInches) {
  if (scheduledInches === null || scheduledInches === undefined || etInches === null || etInches === undefined || etInches < MIN_ET)
    return 'gray';
  const share = scheduledInches / etInches;
  if (share < BANDS.red) return 'red';
  if (share < BANDS.yellow) return 'yellow';
  if (share <= BANDS.greenTop) return 'green';
  return 'split';
}

// Open-Meteo daily grass-reference ET (mm -> in) and rain, past 7 days + 7-day forecast.
export async function fetchOpenMeteo({ lat, lng, fetchImpl = fetch, today }) {
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lng),
    daily: 'et0_fao_evapotranspiration,precipitation_sum',
    precipitation_unit: 'inch',
    timezone: 'auto',
    past_days: '7',
    forecast_days: '7',
  });
  const res = await fetchImpl(`https://api.open-meteo.com/v1/forecast?${params}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Open-Meteo: HTTP ${res.status}`);
  const body = await res.json();
  const d = body.daily || {};
  return (d.time || []).map((date, i) => ({
    date,
    refEtIn:
      typeof d.et0_fao_evapotranspiration?.[i] === 'number' ? Math.round((d.et0_fao_evapotranspiration[i] / 25.4) * 1000) / 1000 : null,
    rainIn: typeof d.precipitation_sum?.[i] === 'number' ? d.precipitation_sum[i] : 0,
    source: today && date < today ? 'measured' : 'forecast',
  }));
}
