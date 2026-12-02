// Supabase/Postgres store backed by one generic `farm_records` table (see supabase/migrations).
// Uses the service-role key on the server only; row-level security blocks every other caller.
import { createClient } from '@supabase/supabase-js';
import { assertCollection, matches } from './shared.js';

const TABLE = 'farm_records';

export function createSupabaseStore({ url, serviceKey, client } = {}) {
  let db = client;
  const conn = () => {
    if (db) return db;
    if (!url || !serviceKey) throw new Error('Supabase storage needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
    db = createClient(url, serviceKey, { auth: { persistSession: false } });
    return db;
  };
  const toRecord = (row) => ({ ...row.data, id: row.id, createdAt: row.created_at, updatedAt: row.updated_at });
  const check = ({ data, error }) => {
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data;
  };

  return {
    provider: 'supabase',
    async ping() {
      check(await conn().from(TABLE).select('id', { head: true, count: 'exact' }).limit(1));
      return { ok: true, detail: 'Connected to Supabase.' };
    },
    async list(c, { where } = {}) {
      assertCollection(c);
      let q = conn().from(TABLE).select('*').eq('collection', c).order('created_at');
      if (where && Object.keys(where).length) q = q.contains('data', where);
      return check(await q)
        .map(toRecord)
        .filter((r) => matches(r, where));
    },
    async get(c, id) {
      assertCollection(c);
      const row = check(await conn().from(TABLE).select('*').eq('collection', c).eq('id', id).maybeSingle());
      return row ? toRecord(row) : null;
    },
    async insert(c, record) {
      assertCollection(c);
      const { id, createdAt, updatedAt, ...data } = record;
      const payload = { collection: c, data, ...(id ? { id } : {}) };
      return toRecord(check(await conn().from(TABLE).insert(payload).select().single()));
    },
    async update(c, id, patch) {
      const current = await this.get(c, id);
      if (!current) return null;
      const { id: _i, createdAt, updatedAt, ...data } = { ...current, ...patch };
      const row = check(
        await conn().from(TABLE).update({ data, updated_at: new Date().toISOString() }).eq('collection', c).eq('id', id).select().single(),
      );
      return toRecord(row);
    },
    async remove(c, id) {
      assertCollection(c);
      const rows = check(await conn().from(TABLE).delete().eq('collection', c).eq('id', id).select('id'));
      return rows.length > 0;
    },
  };
}
