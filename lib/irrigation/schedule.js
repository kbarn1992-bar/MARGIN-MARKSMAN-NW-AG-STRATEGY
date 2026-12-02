// Weekly irrigation schedule, in the AIO shape: for each pivot, a Monday-to-Sunday week of
// on/off marks, at most one per half-day block (AM starts 8:00, PM starts 17:00).
//   schedules/{id} = { pivotId, weekStart: 'YYYY-MM-DD', carryOn: bool, events: [{ day: 0-6, half: 'am'|'pm', type: 'on'|'off' }] }
// Scheduled inches = wet hours x GPM x 60 / (27,154 x acres), the same formula AIO uses for
// both scheduled and applied water, so the two compare directly.

export const GALLONS_PER_ACRE_INCH = 27154;
export const BLOCK_HOUR = { am: 8, pm: 17 };
const WEEK_HOURS = 168;

export function eventHour(ev) {
  return ev.day * 24 + (BLOCK_HOUR[ev.half] ?? 8);
}

export function cleanEvents(events) {
  const seen = new Map();
  for (const ev of Array.isArray(events) ? events : []) {
    const day = Number(ev?.day);
    if (!Number.isInteger(day) || day < 0 || day > 6) continue;
    if (!['am', 'pm'].includes(ev.half) || !['on', 'off'].includes(ev.type)) continue;
    seen.set(`${day}${ev.half}`, { day, half: ev.half, type: ev.type }); // one mark per half-day
  }
  return [...seen.values()].sort((a, b) => eventHour(a) - eventHour(b));
}

// Hours the pivot runs wet in the week. `carryOn` = it was already running at Monday 00:00.
export function wetHours(events, carryOn = false) {
  let on = carryOn ? 0 : null;
  let total = 0;
  for (const ev of cleanEvents(events)) {
    const h = eventHour(ev);
    if (ev.type === 'on' && on === null) on = h;
    if (ev.type === 'off' && on !== null) {
      total += h - on;
      on = null;
    }
  }
  if (on !== null) total += WEEK_HOURS - on;
  return total;
}

// Whether the pivot is still running at the end of the week (carries into next week).
export function endsOn(events, carryOn = false) {
  let state = carryOn;
  for (const ev of cleanEvents(events)) state = ev.type === 'on';
  return state;
}

export function inchesPerHour(gpm, acres) {
  return gpm > 0 && acres > 0 ? (gpm * 60) / (GALLONS_PER_ACRE_INCH * acres) : null;
}

export function scheduledInches({ events, carryOn, gpm, acres }) {
  const perHour = inchesPerHour(gpm, acres);
  return perHour === null ? null : Math.round(wetHours(events, carryOn) * perHour * 100) / 100;
}

// Degrees between the two stop angles; equal/missing = full circle.
export function travelDegrees(reverseAngle, forwardAngle) {
  const rev = Number(reverseAngle) || 0;
  const fwd = Number(forwardAngle) || 0;
  if (rev === fwd) return 360;
  const arc = fwd - rev;
  return arc < 0 ? arc + 360 : arc;
}

// Acres under the pivot: pi x length^2 scaled by its arc. Corner machines: use field acres.
export function circleAcres(lengthFt, arcDegrees = 360) {
  return lengthFt > 0 ? Math.round(((Math.PI * lengthFt * lengthFt) / 43560) * (arcDegrees / 360) * 10) / 10 : null;
}

export function pivotAcres(pivot) {
  if (pivot.hasCornerMachine && pivot.fieldAcres) return pivot.fieldAcres;
  return circleAcres(Number(pivot.lengthFt), travelDegrees(pivot.reverseAngle, pivot.forwardAngle)) || Number(pivot.fieldAcres) || null;
}

// Hours of running to put down `inches` (net of system efficiency).
export function hoursForInches(inches, { gpm, acres, efficiency = 1 }) {
  const perHour = inchesPerHour(gpm, acres);
  return perHour ? inches / (perHour * efficiency) : null;
}

// Turn water-balance plan events into on/off marks for one week: start on the event's day
// (AM block), stop after the hours it needs, rounded to the nearest half-day block.
export function marksFromPlan(planEvents, weekStart, { gpm, acres, efficiency }) {
  const marks = [];
  const dayIndex = (iso) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${weekStart}T00:00:00Z`)) / 86400000);
  for (const e of planEvents) {
    const d = dayIndex(e.date);
    if (d < 0 || d > 6) continue;
    const hours = hoursForInches(e.netIn, { gpm, acres, efficiency });
    if (!hours) continue;
    marks.push({ day: d, half: 'am', type: 'on' });
    const stop = d * 24 + BLOCK_HOUR.am + hours;
    if (stop < WEEK_HOURS) {
      const sd = Math.floor(stop / 24);
      const hourOfDay = stop - sd * 24;
      const half = hourOfDay < 12.5 ? 'am' : 'pm';
      if (sd <= 6) marks.push({ day: sd, half, type: 'off' });
    }
  }
  return cleanEvents(marks);
}
