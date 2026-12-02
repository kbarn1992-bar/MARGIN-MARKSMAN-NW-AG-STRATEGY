'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireOperator } from '../../../lib/session.js';
import { agworld, db } from '../../../lib/runtime.js';
import { cleanFieldEdit, cleanPin, importMap } from '../../../lib/map/service.js';
import { syncFields } from '../../../lib/agworld/client.js';

const back = (key, msg) => redirect(`/map?${key}=${encodeURIComponent(msg)}`);

// Called from the import widget with shapes parsed in the browser.
export async function importMapAction(payload) {
  await requireOperator();
  const result = await importMap(db(), payload || {});
  revalidatePath('/map');
  return result;
}

export async function saveFieldAction(fd) {
  await requireOperator();
  await db().update('fields', String(fd.get('id')), cleanFieldEdit(Object.fromEntries(fd.entries())));
  revalidatePath('/map');
  back('msg', 'Field saved.');
}

export async function deleteFieldAction(fd) {
  await requireOperator();
  await db().remove('fields', String(fd.get('id')));
  revalidatePath('/map');
  back('msg', 'Field removed.');
}

export async function addPinAction(fd) {
  await requireOperator();
  let pin;
  try {
    pin = cleanPin(Object.fromEntries(fd.entries()));
  } catch (e) {
    back('err', e.message);
  }
  await db().insert('farmPoints', pin);
  revalidatePath('/map');
  back('msg', `${pin.name} added.`);
}

export async function deletePinAction(fd) {
  await requireOperator();
  await db().remove('farmPoints', String(fd.get('id')));
  revalidatePath('/map');
  back('msg', 'Pin removed.');
}

export async function syncAgworldAction(fd) {
  await requireOperator();
  const client = agworld();
  if (!client) back('err', 'Agworld isn’t connected (INTEGRATION_MODE=standalone).');
  let r;
  try {
    r = await syncFields(db(), client, String(fd.get('seasonId')));
  } catch (e) {
    back('err', `Agworld sync failed: ${e.message}`);
  }
  revalidatePath('/map');
  back('msg', `Agworld: ${r.created} new, ${r.updated} updated (${r.total} fields).`);
}
