'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { config, db } from '../../../lib/runtime.js';
import { requireOperator } from '../../../lib/session.js';
import {
  PotatoError,
  addCheck,
  addLoad,
  addTemp,
  addTreatment,
  logPipes,
  removeBay,
  removeEntry,
  removeLot,
  removeSite,
  saveBay,
  saveLot,
  saveSite,
} from '../../../lib/potato/service.js';

const go = (path, key, msg) => redirect(`${path}${path.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(msg)}`);
const obj = (fd) => Object.fromEntries([...fd.entries()].filter(([k]) => !k.startsWith('$')));
const bayPath = (fd) => `/potato/bays/${encodeURIComponent(String(fd.get('bayId') || ''))}`;

async function run(path, fn, okMsg) {
  await requireOperator();
  let result;
  try {
    result = await fn(db());
  } catch (error) {
    if (error instanceof PotatoError) go(path, 'err', error.message);
    throw error;
  }
  revalidatePath('/potato', 'layout');
  go(typeof path === 'function' ? path(result) : path, 'msg', okMsg);
}

export async function saveSiteAction(fd) {
  await run('/potato', (s) => saveSite(s, obj(fd)), `${fd.get('name')} saved.`);
}

export async function removeSiteAction(fd) {
  await run('/potato', (s) => removeSite(s, fd.get('id')), 'Site removed.');
}

export async function saveBayAction(fd) {
  const data = obj(fd);
  const back = data.id ? `/potato/bays/${encodeURIComponent(data.id)}` : '/potato';
  await requireOperator();
  let bay;
  try {
    bay = await saveBay(db(), data);
  } catch (error) {
    if (error instanceof PotatoError) go(back, 'err', error.message);
    throw error;
  }
  revalidatePath('/potato', 'layout');
  go(`/potato/bays/${encodeURIComponent(bay.id)}`, 'msg', data.id ? 'Bay saved.' : `${bay.name} added. Now add the fields stored in it.`);
}

export async function removeBayAction(fd) {
  await requireOperator();
  try {
    await removeBay(db(), fd.get('bayId'));
  } catch (error) {
    if (error instanceof PotatoError) go(bayPath(fd), 'err', error.message);
    throw error;
  }
  revalidatePath('/potato', 'layout');
  go('/potato', 'msg', 'Bay removed.');
}

export async function saveLotAction(fd) {
  const data = obj(fd);
  await run(bayPath(fd), (s) => saveLot(s, data), `${data.name} saved.`);
}

export async function removeLotAction(fd) {
  await run(bayPath(fd), (s) => removeLot(s, fd.get('id')), 'Field removed from this bay.');
}

export async function logPipesAction(fd) {
  const data = obj(fd);
  await run(bayPath(fd), (s) => logPipes(s, data), data.type === 'fill' ? 'Pipes marked full.' : 'Pipes marked hauled out.');
}

export async function addLoadAction(fd) {
  await run(bayPath(fd), (s) => addLoad(s, obj(fd)), 'Load logged.');
}

export async function addTempAction(fd) {
  await run(bayPath(fd), (s) => addTemp(s, obj(fd)), 'Temperature logged.');
}

export async function addCheckAction(fd) {
  const checklist = config().potatoStorage.checklist;
  const results = Object.fromEntries(checklist.map((item, i) => [item, fd.get(`r${i}`)]));
  await run(bayPath(fd), (s) => addCheck(s, { ...obj(fd), results }, checklist), 'Storage check saved.');
}

export async function addTreatmentAction(fd) {
  await run(bayPath(fd), (s) => addTreatment(s, obj(fd)), 'Treatment logged.');
}

export async function removeEntryAction(fd) {
  await run(bayPath(fd), (s) => removeEntry(s, String(fd.get('collection')), fd.get('id')), 'Removed.');
}
