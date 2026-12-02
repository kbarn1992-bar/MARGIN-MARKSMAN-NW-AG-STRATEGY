#!/usr/bin/env node
// `npm run check`: validates config/client.config.json and lists which env values are set
// (never prints the values). Loads .env.local if present.
import fs from 'node:fs';
import { buildConfig, envStatus, readClientFile } from '../lib/config.js';
import { PROVIDERS } from '../lib/irrigation/adapters/index.js';

if (fs.existsSync('.env.local')) {
  for (const line of fs.readFileSync('.env.local', 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

let ok = true;
const mark = (good) => (good ? 'ok  ' : 'MISS');
try {
  const cfg = buildConfig({ fileData: readClientFile().data });
  console.log(
    `Client: ${cfg.client.farmName || '(not set)'}  storage=${cfg.storage.provider}  irrigation=${cfg.irrigationProvider}  mode=${cfg.integrationMode}`,
  );
  const need = ['SESSION_SECRET', 'ADMIN_PASSWORD_HASH', 'APP_BASE_URL'];
  if (cfg.storage.provider === 'supabase') need.push('SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY');
  for (const n of PROVIDERS[cfg.irrigationProvider]?.env || []) if (!n.includes('optional')) need.push(n);
  if (cfg.integrationMode === 'agworld') need.push('AGWORLD_API_TOKEN');
  for (const e of envStatus(need)) {
    console.log(`  ${mark(e.present)} ${e.name}`);
    ok &&= e.present;
  }
  if (!cfg.configured) {
    console.log('  MISS client profile (run npm run setup)');
    ok = false;
  }
} catch (e) {
  console.error(`Config error: ${e.message}`);
  ok = false;
}
process.exit(ok ? 0 : 1);
