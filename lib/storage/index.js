// Storage module. Every store exposes the same small API so the rest of the app never knows
// where data lives:
//   list(collection, { where })  get(collection, id)  insert(collection, record)
//   update(collection, id, patch) remove(collection, id)  ping()
// Records are plain JSON objects with `id`, `createdAt` and `updatedAt`.
import { createLocalStore } from './local.js';
import { createMemoryStore } from './memory.js';
import { createSupabaseStore } from './supabase.js';

export { COLLECTIONS, matches, assertCollection } from './shared.js';

export function createStore(storageConfig, env = process.env) {
  switch (storageConfig.provider) {
    case 'memory':
      return createMemoryStore();
    case 'supabase':
      return createSupabaseStore({
        url: env.SUPABASE_URL,
        serviceKey: env.SUPABASE_SERVICE_ROLE_KEY,
        publishableKey: env.SUPABASE_PUBLISHABLE_KEY,
        accessKey: env.FARMOS_DB_KEY,
      });
    case 'local':
    default:
      return createLocalStore({ dataDir: storageConfig.dataDir });
  }
}
