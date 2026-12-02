#!/usr/bin/env node
// Interactive client onboarding: `npm run setup`
// Writes config/client.config.json (non-secret settings) and .env.local (logins, keys), both
// git-ignored. Passwords are typed here on the server, never in the web app.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { hashPassword, randomSecret } from '../lib/security.js';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const CONFIG = path.join(root, 'config', 'client.config.json');
const ENV = path.join(root, '.env.local');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
const ask = (q, def = '') => new Promise((res) => rl.question(`${q}${def ? ` [${def}]` : ''}: `, (a) => res(a.trim() || def)));
function askHidden(q) {
  return new Promise((res) => {
    const write = rl._writeToOutput;
    rl._writeToOutput = (s) => (s.includes(q) ? write.call(rl, s) : write.call(rl, '*'));
    rl.question(`${q}: `, (a) => {
      rl._writeToOutput = write;
      process.stdout.write('\n');
      res(a);
    });
  });
}
const pick = async (q, options, def) => {
  for (;;) {
    const a = (await ask(`${q} (${options.join(' / ')})`, def)).toLowerCase();
    if (options.includes(a)) return a;
    console.log(`  Choose one of: ${options.join(', ')}`);
  }
};
const yes = async (q, def = 'y') => (await ask(`${q} (y/n)`, def)).toLowerCase().startsWith('y');

function readEnv() {
  if (!fs.existsSync(ENV)) return {};
  return Object.fromEntries(
    fs
      .readFileSync(ENV, 'utf8')
      .split('\n')
      .filter((l) => /^[A-Z0-9_]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
  );
}

async function main() {
  console.log('\nFarm OS client setup — NW AG STRATEGY × MARGIN MARKSMAN\n');
  if ((fs.existsSync(CONFIG) || fs.existsSync(ENV)) && !(await yes('A setup already exists. Update it?', 'n'))) return rl.close();
  const env = readEnv();
  const prior = fs.existsSync(CONFIG)
    ? JSON.parse(fs.readFileSync(CONFIG, 'utf8'))
    : JSON.parse(fs.readFileSync(path.join(root, 'config', 'client.config.example.json'), 'utf8'));
  delete prior.$comment;

  console.log('\n— Client profile');
  prior.client.farmName = await ask('Farm / client name', prior.client.farmName);
  prior.client.operator = await ask('Operator (owner or manager)', prior.client.operator);
  prior.client.contactEmail = await ask('Contact email', prior.client.contactEmail);
  prior.client.timezone = await ask('Time zone', prior.client.timezone);
  const lat = await ask('Map center latitude', String(prior.map.center[0]));
  const lng = await ask('Map center longitude', String(prior.map.center[1]));
  prior.map.center = [Number(lat), Number(lng)];
  prior.modules.procurement = await yes('Use input procurement (bid links)?');
  prior.modules.irrigation = await yes('Use irrigation scheduling?');
  prior.modules.map = await yes('Use the farm map?');
  prior.modules.potatoStorage = await yes('Use potato storage (cellars, pipes, temps, shrink)?');

  console.log('\n— Operator sign-in');
  if (!env.ADMIN_PASSWORD_HASH || (await yes('Set a new operator password?', 'n'))) {
    for (;;) {
      const p1 = await askHidden('Operator password (10+ characters)');
      const p2 = await askHidden('Again');
      if (p1 !== p2) console.log('  Those didn’t match.');
      else if (p1.length < 10) console.log('  Use at least 10 characters.');
      else {
        env.ADMIN_PASSWORD_HASH = hashPassword(p1);
        break;
      }
    }
  }
  env.SESSION_SECRET ||= randomSecret(32);
  env.APP_BASE_URL = await ask('Public address vendors open bid links on', env.APP_BASE_URL || 'http://localhost:3000');

  console.log('\n— Storage module');
  env.STORAGE_PROVIDER = await pick('Where should data be stored', ['local', 'supabase'], env.STORAGE_PROVIDER || 'local');
  if (env.STORAGE_PROVIDER === 'local') env.DATA_DIR = await ask('Data folder', env.DATA_DIR || './data');
  else {
    env.SUPABASE_URL = await ask('Supabase project URL', env.SUPABASE_URL);
    env.SUPABASE_SERVICE_ROLE_KEY = (await askHidden('Supabase service role key (blank = keep)')) || env.SUPABASE_SERVICE_ROLE_KEY || '';
    console.log('  Remember to apply supabase/migrations to that project.');
  }

  if (prior.modules.irrigation) {
    console.log('\n— Irrigation');
    env.IRRIGATION_PROVIDER = await pick(
      'Which system does the client use',
      ['fieldnet', 'basestation', 'agsense', 'simulator', 'none'],
      env.IRRIGATION_PROVIDER || 'none',
    );
    if (env.IRRIGATION_PROVIDER === 'fieldnet') {
      env.FIELDNET_CLIENT_ID = await ask('FieldNET API client ID', env.FIELDNET_CLIENT_ID);
      env.FIELDNET_CLIENT_SECRET = (await askHidden('FieldNET API client secret (blank = keep)')) || env.FIELDNET_CLIENT_SECRET || '';
      env.FIELDNET_API_BASE = await ask('FieldNET API base', env.FIELDNET_API_BASE || 'https://v2.api.myfieldnet.com');
    }
    if (env.IRRIGATION_PROVIDER === 'basestation' || env.IRRIGATION_PROVIDER === 'agsense') {
      env.BASESTATION_API_BASE = await ask('BaseStation3 address (…/basestation3services)', env.BASESTATION_API_BASE);
      env.BASESTATION_USERNAME = await ask('BaseStation3 username', env.BASESTATION_USERNAME);
      env.BASESTATION_PASSWORD = (await askHidden('BaseStation3 password (blank = keep)')) || env.BASESTATION_PASSWORD || '';
      env.BASESTATION_FARM_IDS = await ask('BaseStation3 farm IDs, comma separated', env.BASESTATION_FARM_IDS);
    }
  }

  console.log('\n— Agworld');
  env.INTEGRATION_MODE = (await yes('Connect to Agworld? (no = standalone)', env.INTEGRATION_MODE === 'agworld' ? 'y' : 'n'))
    ? 'agworld'
    : 'standalone';
  if (env.INTEGRATION_MODE === 'agworld') {
    env.AGWORLD_API_BASE = await ask('Agworld region host', env.AGWORLD_API_BASE || 'https://us.agworld.co');
    env.AGWORLD_API_TOKEN = (await askHidden('Agworld API token (blank = keep)')) || env.AGWORLD_API_TOKEN || '';
  }

  fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
  fs.writeFileSync(CONFIG, JSON.stringify(prior, null, 2) + '\n');
  const lines = Object.entries(env)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${String(v).replace(/\n/g, '')}`);
  fs.writeFileSync(ENV, `# Written by npm run setup. Secrets: never commit this file.\n${lines.join('\n')}\n`, { mode: 0o600 });
  fs.chmodSync(ENV, 0o600);
  console.log(`\nSaved ${path.relative(root, CONFIG)} and ${path.relative(root, ENV)} (both git-ignored).`);
  console.log('Hosting on Vercel or similar? Copy the .env.local values into the host’s environment settings.');
  console.log('Start the app: npm run dev, then sign in and open Setup to test each connection.\n');
  rl.close();
}

main().catch((e) => {
  console.error(e.message);
  rl.close();
  process.exit(1);
});
