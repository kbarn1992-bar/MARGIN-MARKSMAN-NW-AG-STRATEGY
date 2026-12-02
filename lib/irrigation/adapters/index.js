// Irrigation provider registry. The client picks one with IRRIGATION_PROVIDER; every adapter
// has the same read-only interface: testConnection(), listDevices(), readStatus(pivots).
// Nothing here starts, stops or changes a pivot: schedules are planned in this app and run by
// the crew or the provider's own app.
import { createBasestationAdapter } from './basestation.js';
import { createFieldnetAdapter } from './fieldnet.js';
import { createSimulatorAdapter } from './simulator.js';

export const PROVIDERS = {
  fieldnet: { label: 'FieldNET (Lindsay)', env: ['FIELDNET_CLIENT_ID', 'FIELDNET_CLIENT_SECRET', 'FIELDNET_API_BASE (optional)'] },
  basestation: {
    label: 'BaseStation3 (Valley)',
    env: ['BASESTATION_API_BASE', 'BASESTATION_USERNAME', 'BASESTATION_PASSWORD', 'BASESTATION_FARM_IDS'],
  },
  agsense: {
    label: 'AgSense 365 (via BaseStation3)',
    env: ['BASESTATION_API_BASE', 'BASESTATION_USERNAME', 'BASESTATION_PASSWORD', 'BASESTATION_FARM_IDS'],
  },
  simulator: { label: 'Simulator (demo pivots)', env: [] },
};

export function createIrrigationAdapter(provider, { env = process.env, fetchImpl, timeZone } = {}) {
  const opts = { env, ...(fetchImpl ? { fetchImpl } : {}), timeZone };
  switch (provider) {
    case 'fieldnet':
      return createFieldnetAdapter(opts);
    case 'basestation':
      return createBasestationAdapter({ ...opts, flavor: 'basestation' });
    case 'agsense':
      return createBasestationAdapter({ ...opts, flavor: 'agsense' });
    case 'simulator':
      return createSimulatorAdapter();
    default:
      return null;
  }
}
