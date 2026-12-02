// Server-side singletons wired from config + env. Import only from server code.
import 'server-only';
import { getConfig } from './config.js';
import { createStore } from './storage/index.js';
import { createIrrigationAdapter } from './irrigation/adapters/index.js';
import { createAgworldClient } from './agworld/client.js';
import { todayIn } from './procurement/price-math.js';

let store;
let storeKey;

export function config() {
  return getConfig();
}

export function db() {
  const cfg = getConfig();
  const key = `${cfg.storage.provider}:${cfg.storage.dataDir}`;
  if (!store || storeKey !== key) {
    store = createStore(cfg.storage);
    storeKey = key;
  }
  return store;
}

export function irrigation() {
  const cfg = getConfig();
  return createIrrigationAdapter(cfg.irrigationProvider, { timeZone: cfg.client.timezone });
}

export function agworld() {
  return getConfig().integrationMode === 'agworld' ? createAgworldClient() : null;
}

export function farmToday() {
  return todayIn(getConfig().client.timezone);
}

export function farmName() {
  return getConfig().client.farmName || 'Your farm';
}
