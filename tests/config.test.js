import { describe, expect, it } from 'vitest';
import { buildConfig, envStatus, findSecretKeys } from '../lib/config.js';

describe('client config', () => {
  it('runs as a blank slate with no file', () => {
    const cfg = buildConfig({ fileData: null, env: {} });
    expect(cfg.configured).toBe(false);
    expect(cfg.storage.provider).toBe('local');
    expect(cfg.irrigationProvider).toBe('none');
    expect(cfg.integrationMode).toBe('standalone');
    expect(cfg.client.advisor).toBe('NW AG STRATEGY');
  });

  it('merges the client file and env choices', () => {
    const cfg = buildConfig({
      fileData: { client: { farmName: 'Test Farms' }, modules: { map: false } },
      env: { STORAGE_PROVIDER: 'supabase', IRRIGATION_PROVIDER: 'FieldNET', INTEGRATION_MODE: 'agworld', APP_BASE_URL: 'https://x.test/' },
    });
    expect(cfg.configured).toBe(true);
    expect(cfg.modules).toEqual({ procurement: true, irrigation: true, map: false, potatoStorage: true });
    expect(cfg.storage.provider).toBe('supabase');
    expect(cfg.irrigationProvider).toBe('fieldnet');
    expect(cfg.integrationMode).toBe('agworld');
    expect(cfg.appBaseUrl).toBe('https://x.test');
  });

  it('ignores unknown provider names', () => {
    expect(buildConfig({ env: { IRRIGATION_PROVIDER: 'other' } }).irrigationProvider).toBe('none');
  });

  it('refuses credentials in the JSON file', () => {
    expect(findSecretKeys({ client: { apiKey: 'x', name: 'y' }, fieldnet: { password: 'z' } })).toEqual([
      'client.apiKey',
      'fieldnet.password',
    ]);
    expect(() => buildConfig({ fileData: { agworld: { token: 'abc' } }, env: {} })).toThrow(/must not hold credentials/);
  });

  it('reports env presence without values', () => {
    expect(envStatus(['A', 'B'], { A: 'secret', B: ' ' })).toEqual([
      { name: 'A', present: true },
      { name: 'B', present: false },
    ]);
  });
});
