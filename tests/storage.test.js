import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createStore } from '../lib/storage/index.js';
import { createSupabaseStore } from '../lib/storage/supabase.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'farmos-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

for (const provider of ['memory', 'local']) {
  describe(`${provider} store`, () => {
    const store = createStore({ provider, dataDir: path.join(dir, provider) });
    it('does CRUD with filters', async () => {
      expect((await store.ping()).ok).toBe(true);
      const a = await store.insert('fields', { name: 'North', farm: 'Home' });
      await store.insert('fields', { name: 'South', farm: 'Away' });
      expect(a.id).toBeTruthy();
      expect(a.createdAt).toBeTruthy();
      expect((await store.list('fields')).length).toBe(2);
      expect((await store.list('fields', { where: { farm: 'Home' } })).map((f) => f.name)).toEqual(['North']);
      expect((await store.update('fields', a.id, { crop: 'CORN' })).crop).toBe('CORN');
      expect((await store.get('fields', a.id)).crop).toBe('CORN');
      expect(await store.remove('fields', a.id)).toBe(true);
      expect(await store.get('fields', a.id)).toBeNull();
      expect(await store.update('fields', 'missing', {})).toBeNull();
    });
    it('rejects unknown collections', async () => {
      await expect(store.list('passwords')).rejects.toThrow(/Unknown collection/);
    });
  });
}

describe('local store', () => {
  it('serialises concurrent writes', async () => {
    const store = createStore({ provider: 'local', dataDir: path.join(dir, 'concurrent') });
    await Promise.all(Array.from({ length: 25 }, (_, i) => store.insert('activity', { i })));
    expect((await store.list('activity')).length).toBe(25);
  });
});

describe('supabase store', () => {
  it('needs its env before connecting', async () => {
    await expect(createSupabaseStore({}).list('fields')).rejects.toThrow(/SUPABASE_URL/);
    await expect(createSupabaseStore({ url: 'https://x.supabase.co', publishableKey: 'pk' }).list('fields')).rejects.toThrow(
      /FARMOS_DB_KEY/,
    );
  });
});
