import { randomUUID } from 'node:crypto';
import { assertCollection, matches } from './shared.js';

export function createMemoryStore(seed = {}) {
  const data = new Map(Object.entries(seed).map(([k, rows]) => [k, rows.map((r) => ({ ...r }))]));
  const rows = (c) => {
    assertCollection(c);
    if (!data.has(c)) data.set(c, []);
    return data.get(c);
  };
  return {
    provider: 'memory',
    async ping() {
      return { ok: true, detail: 'In-memory store (data is lost on restart).' };
    },
    async list(c, { where } = {}) {
      return rows(c)
        .filter((r) => matches(r, where))
        .map((r) => structuredClone(r));
    },
    async get(c, id) {
      const hit = rows(c).find((r) => r.id === id);
      return hit ? structuredClone(hit) : null;
    },
    async insert(c, record) {
      const now = new Date().toISOString();
      const row = { ...structuredClone(record), id: record.id || randomUUID(), createdAt: now, updatedAt: now };
      rows(c).push(row);
      return structuredClone(row);
    },
    async update(c, id, patch) {
      const row = rows(c).find((r) => r.id === id);
      if (!row) return null;
      Object.assign(row, structuredClone(patch), { id, updatedAt: new Date().toISOString() });
      return structuredClone(row);
    },
    async remove(c, id) {
      const list = rows(c);
      const i = list.findIndex((r) => r.id === id);
      if (i >= 0) list.splice(i, 1);
      return i >= 0;
    },
  };
}
