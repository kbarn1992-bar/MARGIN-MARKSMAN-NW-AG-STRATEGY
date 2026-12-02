// Valley BaseStation3 adapter (read-only), also used for AgSense 365 panels that a farm sees
// in BaseStation3. Ported from AIO cloud-run/sync-basestation-pivots.
//
// Each farm has its own BaseStation3 server, e.g. http://<farm>.basestation3.com:8080/basestation3services
//   login   POST {base}/UserMgmt.svc/User/Login {UserName, Password} -> header Securitytoken + body.UserId
//   pivot   GET  {base}/deviceconfigurationservice.svc/GetUniversalPanel/{guid}
//   farm    GET  {base}/deviceconfigurationservice.svc/DevicesByFarmIdAndUserId/{farmGuid}/{userId}
// AgSense panels (ICON Link, CommanderVP) answer 500 on GetUniversalPanel, so they are read from
// their farm's device list instead (pivot.farmGuid must be set).
// Env: BASESTATION_API_BASE, BASESTATION_USERNAME, BASESTATION_PASSWORD, BASESTATION_FARM_IDS (comma list, for discovery)
import { numOrNull, pivotStatus, requestJson } from './http.js';

const AGSENSE_STALE_MINUTES = 180;
const NORMAL = { sis: 'SIS', command: 'Command', 'auto-stop': 'Auto-Stop' };
const FAULTS = {
  safety: 'Safety Stop',
  'system safety': 'Sys Safety',
  'low pressure': 'Low PSI',
  'high water pressure': 'High PSI',
  pressure: 'Pressure',
  power: 'Power Fault',
};
const isTrue = (v) => v === true || v === 'true';
const titleCase = (s) => s.replace(/\b([a-z])/g, (c) => c.toUpperCase());

function parseReasons(text) {
  const seen = [];
  String(text || '')
    .replace(/^shutdown:\s*/i, '')
    .split(',')
    .forEach((part) => {
      const r = part.trim().toLowerCase();
      if (r && !seen.includes(r)) seen.push(r);
    });
  return seen;
}

export function stopLabel({ running, direction, wet, shutDownFault, noSignal }) {
  if (noSignal) return { statusLabel: 'No Signal', statusTone: 'info' };
  if (running) {
    const dir = String(direction || '').toLowerCase() === 'reverse' ? 'Reverse' : 'Forward';
    return { statusLabel: wet ? `${dir} Wet` : dir, statusTone: null };
  }
  const reasons = parseReasons(shutDownFault);
  if (!reasons.length) return { statusLabel: 'Stopped', statusTone: null };
  const fault = reasons.find((r) => !(r in NORMAL));
  if (fault) return { statusLabel: FAULTS[fault] || `${titleCase(fault)} Fault`, statusTone: 'fault' };
  return { statusLabel: `Stopped: ${reasons.map((r) => NORMAL[r]).join('/')}`, statusTone: null };
}

// BaseStation writes farm-local text times ("10/26/2026 02:03:10 PM").
function minutesSince(text, timeZone, now = new Date()) {
  if (!text) return null;
  const then = new Date(text);
  if (Number.isNaN(then.getTime())) return null;
  const nowFarm = new Date(now.toLocaleString('en-US', { timeZone }));
  return (nowFarm - then) / 60000;
}

function pickPressure(status, sup) {
  if (isTrue(sup.IsShowRemotePressure)) return sup.RemotePressure;
  if (isTrue(sup.IsShowEndPressure)) return sup.EndPressure;
  return sup.CurrentPressure ?? status.Pressure;
}

// One BaseStation3 / AgSense response -> normalised status.
export function readPanel(data, { externalId, timeZone = 'America/Boise', now = new Date() } = {}) {
  const isAgSense = !data.PivotBasicStatus && Boolean(data.AgSenseBasicStatus || data.AgSenseSupplementaryStates);
  if (!data.PivotBasicStatus && !isAgSense) throw new Error('Unrecognised BaseStation3 response');
  const status = data.PivotBasicStatus || data.AgSenseBasicStatus || {};
  const sup = data.PivotSupplementaryStates || data.AgSenseSupplementaryStates || {};
  const len = Number(data.MachineLength);
  const lengthFt = Number.isFinite(len) && len > 0 ? Math.round(len * 10) / 10 : null;
  const pressurePsi = numOrNull(pickPressure(status, sup));

  if (isAgSense) {
    const statusDate = status.StatusDate ?? null;
    const age = minutesSince(statusDate, timeZone, now);
    const stale = age !== null && age > AGSENSE_STALE_MINUTES;
    const raw = sup.SystemStatus ?? status.SystemStatus ?? null;
    const water = status.Water ?? sup.Water ?? null;
    const running = !stale && raw === 'Running';
    const direction = status.Direction ?? sup.Direction ?? null;
    return pivotStatus({
      externalId,
      systemStatus: stale ? 'No signal' : raw === 'Running' ? 'Running' : 'Stopped',
      running,
      wet: water === 'on',
      direction,
      angle: numOrNull(status.Angle ?? sup.Angle),
      percentTimer: numOrNull(sup.PercentTimer ?? status.AppliedPercent),
      pressurePsi,
      lengthFt,
      forwardAngle: numOrNull(status.MaxAngle),
      reverseAngle: numOrNull(status.MinAngle),
      lastUpdated: statusDate,
      source: 'agsense',
      ...stopLabel({ running, direction, wet: water === 'on', shutDownFault: sup.ShutDownFault ?? status.ShutDownFault, noSignal: stale }),
    });
  }
  const noSignal = status.PollingState === false || status.PollingState === 'false';
  const running = !noSignal && status.SystemStatus === 'Running';
  const wet = (status.WaterMode ?? sup.WaterMode) === 'Wet';
  return pivotStatus({
    externalId,
    name: typeof status.PivotName === 'string' ? status.PivotName.trim() : null,
    systemStatus: noSignal ? 'No signal' : running ? 'Running' : 'Stopped',
    running,
    wet,
    direction: status.Direction ?? null,
    angle: numOrNull(status.CurrentPosition),
    percentTimer: numOrNull(status.PercentTimer),
    pressurePsi,
    lengthFt,
    forwardAngle: numOrNull(status.ForwardAngle),
    reverseAngle: numOrNull(status.ReverseAngle),
    lastUpdated: status.StatusDate ?? null,
    source: 'basestation',
    ...stopLabel({
      running,
      direction: status.Direction ?? sup.Direction,
      wet,
      shutDownFault: sup.ShutDownFault ?? status.ShutDownFault,
      noSignal,
    }),
  });
}

export function createBasestationAdapter({ env = process.env, fetchImpl = fetch, flavor = 'basestation', timeZone } = {}) {
  const base = (env.BASESTATION_API_BASE || '').replace(/\/+$/, '');
  const farmIds = String(env.BASESTATION_FARM_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  async function login() {
    if (!base || !env.BASESTATION_USERNAME || !env.BASESTATION_PASSWORD) {
      throw new Error('Set BASESTATION_API_BASE, BASESTATION_USERNAME and BASESTATION_PASSWORD.');
    }
    const { res, data } = await requestJson(fetchImpl, `${base}/UserMgmt.svc/User/Login`, {
      method: 'POST',
      label: 'BaseStation3 login',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ UserName: env.BASESTATION_USERNAME, Password: env.BASESTATION_PASSWORD }),
    });
    const securityToken = res.headers.get('securitytoken');
    if (!securityToken || !data?.UserId) throw new Error('BaseStation3 login response missing Securitytoken or UserId');
    return { securityToken, userId: data.UserId };
  }
  const authHeaders = (auth) => ({ Securitytoken: auth.securityToken, Userid: auth.userId });
  async function farmDevices(auth, farmGuid) {
    const { data } = await requestJson(
      fetchImpl,
      `${base}/deviceconfigurationservice.svc/DevicesByFarmIdAndUserId/${encodeURIComponent(farmGuid)}/${encodeURIComponent(auth.userId)}`,
      {
        label: 'BaseStation3 farm device list',
        headers: authHeaders(auth),
      },
    );
    if (!Array.isArray(data)) throw new Error('BaseStation3 farm device list was not a list');
    return data;
  }

  return {
    id: flavor,
    label: flavor === 'agsense' ? 'AgSense 365 (via BaseStation3)' : 'BaseStation3 (Valley)',
    requiredEnv: ['BASESTATION_API_BASE', 'BASESTATION_USERNAME', 'BASESTATION_PASSWORD'],
    async testConnection() {
      const auth = await login();
      let count = 0;
      for (const f of farmIds) count += (await farmDevices(auth, f)).length;
      return {
        ok: true,
        detail: farmIds.length
          ? `Signed in. ${count} device(s) on ${farmIds.length} farm(s).`
          : 'Signed in. Add BASESTATION_FARM_IDS to list devices.',
      };
    },
    async listDevices() {
      const auth = await login();
      const out = [];
      for (const farmGuid of farmIds) {
        for (const d of await farmDevices(auth, farmGuid)) {
          const isAg = Boolean(d.AgSenseBasicStatus || d.AgSenseSupplementaryStates);
          if ((flavor === 'agsense') !== isAg) continue;
          out.push({ externalId: String(d.Id), name: d.Name || d.DeviceName || d.PivotBasicStatus?.PivotName || String(d.Id), farmGuid });
        }
      }
      return out;
    },
    async readStatus(pivots) {
      const auth = await login();
      const out = new Map();
      const farmCache = new Map();
      for (const p of pivots) {
        try {
          let data;
          if (flavor === 'agsense' || p.farmGuid) {
            if (!p.farmGuid) throw new Error('AgSense devices need their BaseStation3 farm ID');
            if (!farmCache.has(p.farmGuid)) farmCache.set(p.farmGuid, farmDevices(auth, p.farmGuid));
            const device = (await farmCache.get(p.farmGuid)).find((d) => String(d.Id) === String(p.externalId));
            if (!device) throw new Error('Device not found in its farm device list');
            data = {
              AgSenseBasicStatus: device.AgSenseBasicStatus,
              AgSenseSupplementaryStates: device.AgSenseSupplementaryStates,
              PivotBasicStatus: device.PivotBasicStatus,
              PivotSupplementaryStates: device.PivotSupplementaryState || device.PivotSupplementaryStates,
              MachineLength: device.MachineLength,
            };
          } else {
            ({ data } = await requestJson(
              fetchImpl,
              `${base}/deviceconfigurationservice.svc/GetUniversalPanel/${encodeURIComponent(p.externalId)}`,
              {
                label: 'BaseStation3 pivot status',
                headers: authHeaders(auth),
              },
            ));
          }
          out.set(p.externalId, readPanel(data, { externalId: p.externalId, timeZone }));
        } catch (error) {
          out.set(
            p.externalId,
            pivotStatus({ externalId: p.externalId, statusLabel: 'Read failed', statusTone: 'warning', error: error.message }),
          );
        }
      }
      return out;
    },
  };
}
