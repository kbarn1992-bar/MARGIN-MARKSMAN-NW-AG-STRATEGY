// One JSON file per collection under DATA_DIR. Writes go to a temp file and are renamed into
// place so a crash never leaves a half-written file. Suited to a single-machine install.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { assertCollection, matches } from './shared.js';

export function createLocalStore({ dataDir }) {
  const dir = path.resolve(/* turbopackIgnore: true */ process.cwd(), dataDir || './data');
  let queue = Promise.resolve();
  const serial = (fn) => (queue = queue.then(fn, fn));

  const file = (c) => {
    assertCollection(c);
    return path.join(dir, `${c}.json`);
  };
  async function read(c) {
    try {
      return JSON.parse(await fs.readFile(file(c), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }
  async function write(c, rows) {
    await fs.mkdir(dir, { recursive: true });
    const tmp = `${file(c)}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(rows, null, 2));
    await fs.rename(tmp, file(c));
  }

  return {
    provider: 'local',
    async ping() {
      await fs.mkdir(dir, { recursive: true });
      await fs.access(dir, fs.constants.W_OK);
      return { ok: true, detail: `Saving to ${dir}` };
    },
    async list(c, { where } = {}) {
      return (await read(c)).filter((r) => matches(r, where));
    },
    async get(c, id) {
      return (await read(c)).find((r) => r.id === id) || null;
    },
    insert: (c, record) =>
      serial(async () => {
        const rows = await read(c);
        const now = new Date().toISOString();
        const row = { ...record, id: record.id || randomUUID(), createdAt: now, updatedAt: now };
        rows.push(row);
        await write(c, rows);
        return row;
      }),
    update: (c, id, patch) =>
      serial(async () => {
        const rows = await read(c);
        const row = rows.find((r) => r.id === id);
        if (!row) return null;
        Object.assign(row, patch, { id, updatedAt: new Date().toISOString() });
        await write(c, rows);
        return row;
      }),
    remove: (c, id) =>
      serial(async () => {
        const rows = await read(c);
        const kept = rows.filter((r) => r.id !== id);
        await write(c, kept);
        return kept.length !== rows.length;
      }),
  };
}
