'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireOperator } from '../../../lib/session.js';
import { config, db, farmToday, irrigation } from '../../../lib/runtime.js';
import { cleanPivot, fetchOpenMeteo, saveSchedule, suggestMarks, weekView } from '../../../lib/irrigation/service.js';

const back = (week, key, msg) => redirect(`/irrigation?week=${encodeURIComponent(week || '')}&${key}=${encodeURIComponent(msg)}`);

export async function savePivotAction(fd) {
  await requireOperator();
  const data = Object.fromEntries(fd.entries());
  let pivot;
  try {
    pivot = cleanPivot(data);
  } catch (e) {
    back(data.week, 'err', e.message);
  }
  if (data.id) await db().update('pivots', data.id, pivot);
  else await db().insert('pivots', pivot);
  revalidatePath('/irrigation');
  back(data.week, 'msg', `${pivot.name} saved.`);
}

export async function deletePivotAction(fd) {
  await requireOperator();
  await db().remove('pivots', String(fd.get('id')));
  revalidatePath('/irrigation');
  back(fd.get('week'), 'msg', 'Pivot removed.');
}

export async function importDevicesAction(fd) {
  await requireOperator();
  const adapter = irrigation();
  if (!adapter) back(fd.get('week'), 'err', 'Choose an irrigation provider on Setup first.');
  let devices;
  try {
    devices = await adapter.listDevices();
  } catch (e) {
    back(fd.get('week'), 'err', `Couldn’t list devices: ${e.message}`);
  }
  const store = db();
  const existing = new Set((await store.list('pivots')).map((p) => `${p.provider}:${p.externalId}`));
  let added = 0;
  for (const d of devices) {
    if (existing.has(`${adapter.id}:${d.externalId}`)) continue;
    await store.insert('pivots', cleanPivot({ name: d.name, provider: adapter.id, externalId: d.externalId, farmGuid: d.farmGuid }));
    added++;
  }
  revalidatePath('/irrigation');
  back(fd.get('week'), 'msg', `${added} new pivot${added === 1 ? '' : 's'} added from ${adapter.label}.`);
}

function eventsFromForm(fd) {
  const events = [];
  for (let day = 0; day < 7; day++) {
    for (const half of ['am', 'pm']) {
      const type = fd.get(`m_${day}_${half}`);
      if (type === 'on' || type === 'off') events.push({ day, half, type });
    }
  }
  return events;
}

export async function saveScheduleAction(fd) {
  await requireOperator();
  await saveSchedule(db(), {
    pivotId: String(fd.get('pivotId')),
    weekStart: String(fd.get('week')),
    events: eventsFromForm(fd),
    carryOn: fd.get('carryOn') === 'on',
  });
  revalidatePath('/irrigation');
  back(fd.get('week'), 'msg', 'Schedule saved.');
}

export async function suggestAction(fd) {
  await requireOperator();
  const cfg = config();
  const week = String(fd.get('week'));
  const pivotId = String(fd.get('pivotId'));
  const view = await weekView(db(), {
    weekStart: week,
    cfg,
    today: farmToday(),
    weather: (lat, lng) => fetchOpenMeteo({ lat, lng, today: farmToday() }),
  });
  const row = view.rows.find((r) => r.pivot.id === pivotId);
  let result;
  try {
    result = suggestMarks(row, cfg, week);
  } catch (e) {
    back(week, 'err', e.message);
  }
  await saveSchedule(db(), { pivotId, weekStart: week, events: result.marks, carryOn: row.schedule.carryOn });
  revalidatePath('/irrigation');
  back(
    week,
    'msg',
    `Suggested ${result.plan.events.length} irrigation(s) for ${row.pivot.name} from ET (${result.plan.totalNetIn}" net). Review and adjust before running.`,
  );
}
