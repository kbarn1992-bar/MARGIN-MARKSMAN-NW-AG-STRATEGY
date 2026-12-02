// Checkbook (water balance) irrigation scheduler for center pivots.
// Provider-neutral: it produces a plan; an adapter turns the plan into FieldNET / Base Station /
// AgSense commands. All depths are inches.

export function totalAvailableWater(field) {
  const awc = Number(field?.soil?.awcInPerFt) || 0; // available water capacity, in/ft
  const root = Number(field?.rootZoneFt) || 0;
  return Math.round(awc * root * 1000) / 1000;
}

// For a pivot, depth applied is inversely proportional to speed: at 100% timer it applies
// `appAt100PctIn`; at 50% it applies twice that and takes twice as long per revolution.
export function pivotSettingsForDepth(grossIn, pivot) {
  const base = Number(pivot?.appAt100PctIn);
  const revHours = Number(pivot?.fullCircleHoursAt100);
  if (!(base > 0) || !(revHours > 0)) throw new Error('Pivot needs appAt100PctIn and fullCircleHoursAt100');
  const timer = Math.max(1, Math.min(100, (base / grossIn) * 100));
  const rounded = Math.round(timer);
  return {
    percentTimer: rounded,
    appliedGrossIn: Math.round((base / (rounded / 100)) * 100) / 100,
    revolutionHours: Math.round(revHours * (100 / rounded) * 10) / 10,
  };
}

/**
 * @param field   { name, soil:{awcInPerFt}, rootZoneFt, pivot?:{appAt100PctIn, fullCircleHoursAt100} }
 * @param days    [{ date:'YYYY-MM-DD', etIn, rainIn }]  crop ET (ETc) forecast or actuals
 * @param options { startDepletionIn, mad, maxApplicationPerPassIn, systemEfficiency, effectiveRainCapIn, passHours }
 */
export function planIrrigation(field, days, options = {}) {
  const taw = totalAvailableWater(field);
  if (!(taw > 0)) throw new Error(`Field "${field?.name || '?'}" needs soil AWC (in/ft) and root zone depth (ft).`);
  const mad = options.mad ?? 0.5;
  const efficiency = options.systemEfficiency ?? 0.85;
  const maxPass = options.maxApplicationPerPassIn ?? 1.0;
  const rainCap = options.effectiveRainCapIn ?? 1.0;
  const trigger = mad * taw;
  let depletion = Math.max(0, Math.min(taw, options.startDepletionIn ?? 0));
  let busyUntil = -1; // index of the last day the pivot is still finishing a revolution

  const daily = [];
  const events = [];
  days.forEach((day, i) => {
    const et = Math.max(0, Number(day.etIn) || 0);
    const rain = Math.min(rainCap, Math.max(0, Number(day.rainIn) || 0));
    depletion = Math.max(0, Math.min(taw, depletion + et - rain));
    const nextEt = Math.max(0, Number(days[i + 1]?.etIn) || et);

    let event = null;
    if (i > busyUntil && depletion + nextEt >= trigger) {
      // Refill toward field capacity, limited by what one pass can put down without runoff.
      const netIn = Math.min(depletion + nextEt, maxPass);
      // With pivot speed data, round to a real percent-timer setting; without it, plan the depth only.
      const hasPivot = Number(field.pivot?.appAt100PctIn) > 0 && Number(field.pivot?.fullCircleHoursAt100) > 0;
      const settings = hasPivot ? pivotSettingsForDepth(netIn / efficiency, field.pivot) : { appliedGrossIn: round(netIn / efficiency) };
      const appliedNet = Math.round(settings.appliedGrossIn * efficiency * 100) / 100;
      event = { date: day.date, netIn: appliedNet, ...settings, depletionBeforeIn: round(depletion) };
      depletion = Math.max(0, depletion - appliedNet);
      event.depletionAfterIn = round(depletion);
      const hours = settings.revolutionHours ?? options.passHours ?? 24;
      busyUntil = i + Math.ceil(hours / 24) - 1;
      events.push(event);
    }
    daily.push({
      date: day.date,
      etIn: et,
      rainIn: rain,
      depletionIn: round(depletion),
      stressed: depletion > trigger,
      irrigate: Boolean(event),
    });
  });

  return {
    field: field.name,
    taw,
    triggerIn: round(trigger),
    events,
    daily,
    totalNetIn: round(events.reduce((s, e) => s + e.netIn, 0)),
    stressDays: daily.filter((d) => d.stressed).length,
  };
}

function round(n) {
  return Math.round(n * 100) / 100;
}
