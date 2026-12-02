// Supabase/Postgres store backed by one generic `farm_records` table (see supabase/migrations).
// Two ways to connect, both server-side only:
//   1. SUPABASE_SERVICE_ROLE_KEY: bypasses row-level security (simplest, own project per client).
//   2. SUPABASE_PUBLISHABLE_KEY + FARMOS_DB_KEY: the publishable key plus a secret header that the
//      farm_records RLS policy checks (migration ..._farm_records_access_key.sql). Use this when you
//      can't or don't want to hand the app the service-role key.
import { createClient } from '@supabase/supabase-js';
import { assertCollection, matches } from './shared.js';

const TABLE = 'farm_records';

export function createSupabaseStore({ url, serviceKey, publishableKey, accessKey, client } = {}) {
  let db = client;
  const conn = () => {
    if (db) return db;
    if (url && serviceKey) {
      db = createClient(url, serviceKey, { auth: { persistSession: false } });
    } else if (url && publishableKey && accessKey) {
      db = createClient(url, publishableKey, { auth: { persistSession: false }, global: { headers: { 'x-farmos-key': accessKey } } });
    } else {
      throw new Error(
        'Supabase storage needs SUPABASE_URL plus SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_PUBLISHABLE_KEY and FARMOS_DB_KEY).',
      );
    }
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
