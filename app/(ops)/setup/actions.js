'use server';
import { requireOperator } from '../../../lib/session.js';
import { agworld, db, irrigation } from '../../../lib/runtime.js';
import { createAgworldClient } from '../../../lib/agworld/client.js';

const safe = async (fn) => {
  try {
    return await fn();
  } catch (error) {
    return { ok: false, detail: String(error.message || error).slice(0, 300) };
  }
};

export async function testStorage() {
  await requireOperator();
  return safe(() => db().ping());
}

export async function testIrrigation() {
  await requireOperator();
  const adapter = irrigation();
  if (!adapter) return { ok: false, detail: 'No irrigation provider chosen (IRRIGATION_PROVIDER=none).' };
  return safe(() => adapter.testConnection());
}

export async function testAgworld() {
  await requireOperator();
  return safe(() => (agworld() || createAgworldClient()).testConnection());
}
