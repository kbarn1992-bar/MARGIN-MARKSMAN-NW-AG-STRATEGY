// Small fetch wrapper shared by the irrigation adapters: timeout, JSON, clear errors.
// Error messages never include credentials or response bodies that might echo them.
export async function requestJson(fetchImpl, url, { method = 'GET', headers = {}, body, timeoutMs = 20000, label = 'Request' } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { method, headers: { Accept: 'application/json', ...headers }, body, signal: ctl.signal });
    if (!res.ok) throw new Error(`${label} failed: HTTP ${res.status}`);
    const text = await res.text();
    return { res, data: text ? JSON.parse(text) : null };
  } catch (error) {
    if (error.name === 'AbortError') throw new Error(`${label} timed out`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export const numOrNull = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
export const round1 = (n) => Math.round(n * 10) / 10;

// Normalised pivot status every adapter returns, so screens never care about the brand.
export function pivotStatus(fields) {
  return {
    externalId: null,
    name: null,
    systemStatus: 'No signal', // 'Running' | 'Stopped' | 'No signal'
    running: false,
    wet: false,
    direction: null, // 'Forward' | 'Reverse'
    angle: null,
    percentTimer: null,
    pressurePsi: null,
    lengthFt: null,
    reverseAngle: null,
    forwardAngle: null,
    statusLabel: null,
    statusTone: null, // 'fault' | 'warning' | 'info' | null
    lastUpdated: null,
    ...fields,
  };
}
