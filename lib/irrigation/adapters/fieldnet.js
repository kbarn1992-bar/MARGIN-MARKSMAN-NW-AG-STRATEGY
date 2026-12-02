// Lindsay FieldNET adapter (read-only). Ported from AIO functions/fieldnetSync.js.
// Auth: OAuth2 client credentials at {base}/connect/token, scope "api".
// Data: {base}/irrigation-controllers (paged), one controller per pivot.
// Env: FIELDNET_CLIENT_ID, FIELDNET_CLIENT_SECRET, optional FIELDNET_API_BASE.
import { numOrNull, pivotStatus, requestJson, round1 } from './http.js';

const DEFAULT_BASE = 'https://v2.api.myfieldnet.com';
const PSI_PER_BAR = 14.5038;
const FEET_PER_METER = 3.28084;
const RUNNING_HOLD_HOURS = 72; // "running" with no report for 3 days = No signal
const OFFLINE_RUNNING_HOLD_HOURS = 6;

const STATUS_LABELS = {
  'low-pressure-shutdown': ['Low PSI', 'fault'],
  'alignment-fault': ['Alignment Fault', 'fault'],
  'low-pressure-warning': ['Low PSI Warn', 'warning'],
  'service-stop': ['Service Stop', 'info'],
  'auto-stop-at-barrier': ['Auto Barrier Stop', 'info'],
  'soft-barrier-stop': ['Soft Barrier Stop', 'info'],
  'powered-off': ['Powered Off', 'info'],
  'not-connected': ['Not Connected', 'info'],
  'stopped-wet': ['Stopped Wet', 'info'],
  stopped: ['Stopped', null],
  forward: ['Forward', null],
  'forward-wet': ['Forward Wet', null],
  reverse: ['Reverse', null],
  'reverse-wet': ['Reverse Wet', null],
};

export function statusLabelFor(status) {
  if (!status) return { label: null, tone: null };
  const hit = STATUS_LABELS[status];
  if (hit) return { label: hit[0], tone: hit[1] };
  return {
    label: String(status)
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase()),
    tone: 'info',
  };
}

export function readController(c, now = new Date()) {
  const when = c.last_updated ? new Date(c.last_updated) : null;
  const lastUpdated = when && !Number.isNaN(when.getTime()) ? when : null;
  const status = typeof c.operational_status === 'string' ? c.operational_status : '';
  const dir = typeof c.direction === 'string' ? c.direction.toLowerCase() : '';
  const voltage = numOrNull(c.voltage);
  const bar = numOrNull(c.pressure);
  const speed = numOrNull(c.speed) ?? 0;
  const moving = (dir === 'forward' || dir === 'reverse') && status !== 'not-connected' && status !== 'powered-off';
  const offline = c.communication_status === 'offline' || status === 'not-connected';
  const wetM = numOrNull(c.system_length_wet);
  const dryM = numOrNull(c.system_length);
  const lengthM = wetM > 0 ? wetM : dryM > 0 ? dryM : null;

  let systemStatus = 'Stopped';
  if (status === 'not-connected') systemStatus = 'No signal';
  else if (moving) {
    const age = lastUpdated ? (now - lastUpdated) / 3600000 : Infinity;
    systemStatus = age > RUNNING_HOLD_HOURS || (offline && age > OFFLINE_RUNNING_HOLD_HOURS) ? 'No signal' : 'Running';
  } else if (offline) systemStatus = 'No signal';

  const label = statusLabelFor(status);
  return pivotStatus({
    externalId: String(c.id),
    name: typeof c.name === 'string' ? c.name.trim() : '',
    systemStatus,
    running: systemStatus === 'Running',
    wet: /-wet$/.test(status) || (moving && c.is_water_on === true),
    direction: dir === 'forward' ? 'Forward' : dir === 'reverse' ? 'Reverse' : null,
    angle: numOrNull(c.pivot_angle),
    percentTimer: round1(speed * 100),
    // No voltage reading = the panel sends no analog data; don't show a pressure.
    pressurePsi: bar === null || voltage === null ? null : Math.round(bar * PSI_PER_BAR),
    lengthFt: lengthM === null ? null : Math.round(lengthM * FEET_PER_METER),
    reverseAngle: numOrNull(c.partial_start_angle),
    forwardAngle: numOrNull(c.partial_end_angle),
    statusLabel: systemStatus === 'No signal' && status !== 'not-connected' ? 'No Signal' : label.label,
    statusTone: label.tone,
    lastUpdated: lastUpdated ? lastUpdated.toISOString() : null,
    raw: { status, depthIn: numOrNull(c.application_depth) === null ? null : Math.round((c.application_depth / 25.4) * 100) / 100 },
  });
}

export function createFieldnetAdapter({ env = process.env, fetchImpl = fetch } = {}) {
  const base = (env.FIELDNET_API_BASE || DEFAULT_BASE).replace(/\/+$/, '');
  async function signIn() {
    if (!env.FIELDNET_CLIENT_ID || !env.FIELDNET_CLIENT_SECRET) throw new Error('Set FIELDNET_CLIENT_ID and FIELDNET_CLIENT_SECRET.');
    const { data } = await requestJson(fetchImpl, `${base}/connect/token`, {
      method: 'POST',
      label: 'FieldNET sign-in',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        scope: 'api',
        client_id: env.FIELDNET_CLIENT_ID,
        client_secret: env.FIELDNET_CLIENT_SECRET,
      }),
    });
    if (!data?.access_token) throw new Error('FieldNET sign-in gave no access token');
    return data.access_token;
  }
  async function controllers() {
    const token = await signIn();
    const out = [];
    for (let page = 1; page <= 20; page++) {
      const { data } = await requestJson(fetchImpl, `${base}/irrigation-controllers?page=${page}&page-size=100`, {
        label: 'FieldNET irrigation-controllers',
        headers: { Authorization: `Bearer ${token}` },
      });
      const items = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
      out.push(...items);
      if (items.length < 100) break;
    }
    return out;
  }
  return {
    id: 'fieldnet',
    label: 'FieldNET (Lindsay)',
    requiredEnv: ['FIELDNET_CLIENT_ID', 'FIELDNET_CLIENT_SECRET'],
    async testConnection() {
      const list = await controllers();
      return { ok: true, detail: `Signed in. ${list.length} pivot controller(s) on the account.` };
    },
    async listDevices() {
      return (await controllers()).map((c) => ({ externalId: String(c.id), name: c.name || String(c.id) }));
    },
    async readStatus(pivots) {
      const now = new Date();
      const byId = new Map((await controllers()).map((c) => [String(c.id), readController(c, now)]));
      return new Map(
        pivots.map((p) => [
          p.externalId,
          byId.get(String(p.externalId)) || pivotStatus({ externalId: p.externalId, statusLabel: 'Not in FieldNET' }),
        ]),
      );
    },
  };
}
