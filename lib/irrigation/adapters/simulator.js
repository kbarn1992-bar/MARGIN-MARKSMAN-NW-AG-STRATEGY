// Simulator adapter: fake pivots for demos, training and testing a new install before the
// client's real irrigation login is in. Deterministic per pivot and hour.
import { pivotStatus } from './http.js';

function seeded(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) % 10000) / 10000;
}

export function createSimulatorAdapter({ now = () => new Date() } = {}) {
  return {
    id: 'simulator',
    label: 'Simulator (demo pivots)',
    requiredEnv: [],
    async testConnection() {
      return { ok: true, detail: 'Simulator ready. No real equipment is contacted.' };
    },
    async listDevices() {
      return Array.from({ length: 4 }, (_, i) => ({ externalId: `SIM-${i + 1}`, name: `Demo pivot ${i + 1}` }));
    },
    async readStatus(pivots) {
      const t = now();
      const hour = t.toISOString().slice(0, 13);
      return new Map(
        pivots.map((p) => {
          const r = seeded(`${p.externalId}${hour}`);
          const running = r() > 0.35;
          const wet = running && r() > 0.2;
          const direction = r() > 0.5 ? 'Forward' : 'Reverse';
          return [
            p.externalId,
            pivotStatus({
              externalId: p.externalId,
              name: p.name,
              systemStatus: running ? 'Running' : 'Stopped',
              running,
              wet,
              direction,
              angle: Math.round(r() * 3600) / 10,
              percentTimer: running ? Math.round(30 + r() * 70) : null,
              pressurePsi: running ? Math.round(25 + r() * 20) : 0,
              lengthFt: p.lengthFt || 1300,
              statusLabel: running ? `${direction}${wet ? ' Wet' : ''}` : 'Stopped',
              lastUpdated: t.toISOString(),
              source: 'simulator',
            }),
          ];
        }),
      );
    },
  };
}
