// Client configuration: non-secret settings from config/client.config.json, secrets from the
// environment only. A fresh install with no config still runs: it shows the setup checklist.
import fs from 'node:fs';
import path from 'node:path';

export const IRRIGATION_PROVIDERS = ['none', 'fieldnet', 'basestation', 'agsense', 'simulator'];
export const STORAGE_PROVIDERS = ['local', 'supabase', 'memory'];
export const INTEGRATION_MODES = ['standalone', 'agworld'];

const DEFAULTS = {
  client: {
    farmName: '',
    operator: '',
    advisor: 'NW AG STRATEGY',
    timezone: 'America/Los_Angeles',
    units: 'imperial',
    contactEmail: '',
    deliveryLocations: [],
  },
  modules: { procurement: true, irrigation: true, map: true, potatoStorage: true },
  procurement: { currency: 'USD' },
  irrigation: {
    managementAllowedDepletion: 0.5,
    maxApplicationPerPassIn: 1.0,
    systemEfficiency: 0.85,
    defaultAwcInPerFt: 1.5,
    defaultRootZoneFt: 2,
    alfalfaToGrassRatio: 1.2,
  },
  map: { center: [44.0, -116.0], zoom: 11, basemap: 'esri-imagery' },
  potatoStorage: {
    checklist: [
      'Fans running',
      'Doors / curtains sealed',
      'Signs of rot or pests',
      'Condensation / humidity ok',
      'Temperature within target',
    ],
    products: ['Sprout Nip'],
    tempTargets: { curingDays: 30, targetDeltaF: 1.5, tightBelowF: 0.5, wideAboveF: 3, wideCuringAboveF: 7 },
  },
};

// Keys that look like credentials are refused in the JSON file so nobody pastes a password there.
const SECRET_KEY = /(password|secret|token|api[_-]?key|private[_-]?key|credential)/i;

export function findSecretKeys(value, trail = []) {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, inner]) => {
    const here = [...trail, key];
    const hit = SECRET_KEY.test(key) && key !== '$comment' ? [here.join('.')] : [];
    return [...hit, ...findSecretKeys(inner, here)];
  });
}

function merge(base, extra) {
  if (!extra || typeof extra !== 'object' || Array.isArray(extra)) return extra ?? base;
  const out = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    out[key] = base && typeof base[key] === 'object' && !Array.isArray(base[key]) ? merge(base[key], value) : value;
  }
  return out;
}

export function configPath(env = process.env) {
  return env.CLIENT_CONFIG_PATH || path.join(/* turbopackIgnore: true */ process.cwd(), 'config', 'client.config.json');
}

// Hosted installs (Vercel etc.) have no config file: put the same JSON in CLIENT_CONFIG_JSON.
export function readClientFile(env = process.env) {
  if (env.CLIENT_CONFIG_JSON) {
    const data = JSON.parse(env.CLIENT_CONFIG_JSON);
    delete data.$comment;
    return { file: 'env:CLIENT_CONFIG_JSON', data };
  }
  const file = configPath(env);
  if (!fs.existsSync(/* turbopackIgnore: true */ file)) return { file, data: null };
  const data = JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ file, 'utf8'));
  delete data.$comment;
  return { file, data };
}

function pick(value, allowed, fallback) {
  const v = (value || '').trim().toLowerCase();
  return allowed.includes(v) ? v : fallback;
}

// Builds the full runtime config. `fileData` and `env` are injectable for tests.
export function buildConfig({ fileData = null, env = process.env } = {}) {
  const leaked = findSecretKeys(fileData);
  if (leaked.length) {
    throw new Error(`client.config.json must not hold credentials (found: ${leaked.join(', ')}). Move them to .env.local.`);
  }
  const settings = merge(DEFAULTS, fileData || {});
  return {
    ...settings,
    configured: Boolean(fileData && settings.client.farmName),
    appBaseUrl: (env.APP_BASE_URL || 'http://localhost:3000').replace(/\/+$/, ''),
    storage: {
      provider: pick(env.STORAGE_PROVIDER, STORAGE_PROVIDERS, 'local'),
      dataDir: env.DATA_DIR || './data',
    },
    irrigationProvider: pick(env.IRRIGATION_PROVIDER, IRRIGATION_PROVIDERS, 'none'),
    integrationMode: pick(env.INTEGRATION_MODE, INTEGRATION_MODES, 'standalone'),
  };
}

let cached;
export function getConfig() {
  if (!cached || process.env.NODE_ENV !== 'production') {
    cached = buildConfig({ fileData: readClientFile().data });
  }
  return cached;
}

// What the setup page shows: which values are present, never the values themselves.
export function envStatus(names, env = process.env) {
  return names.map((name) => ({ name, present: Boolean(env[name] && String(env[name]).trim()) }));
}
