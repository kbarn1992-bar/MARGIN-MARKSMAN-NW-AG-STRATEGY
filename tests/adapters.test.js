import { describe, expect, it } from 'vitest';
import { createIrrigationAdapter } from '../lib/irrigation/adapters/index.js';
import { readController, statusLabelFor } from '../lib/irrigation/adapters/fieldnet.js';
import { readPanel, stopLabel } from '../lib/irrigation/adapters/basestation.js';

const jsonRes = (body, headers = {}) => ({
  ok: true,
  status: 200,
  headers: new Map(Object.entries(headers)),
  text: async () => JSON.stringify(body),
});

describe('FieldNET', () => {
  const now = new Date('2027-07-01T12:00:00Z');
  it('reads a running wet controller', () => {
    const s = readController(
      {
        id: 7,
        name: ' 11-A ',
        last_updated: '2027-07-01T11:00:00Z',
        operational_status: 'forward-wet',
        direction: 'forward',
        speed: 0.6,
        voltage: 480,
        pressure: 2,
        pivot_angle: 123.4,
        system_length_wet: 400,
      },
      now,
    );
    expect(s).toMatchObject({
      externalId: '7',
      name: '11-A',
      systemStatus: 'Running',
      running: true,
      wet: true,
      direction: 'Forward',
      percentTimer: 60,
      pressurePsi: 29,
      lengthFt: 1312,
      statusLabel: 'Forward Wet',
    });
  });
  it('treats stale or offline pivots as No signal and flags faults', () => {
    expect(
      readController({ id: 1, operational_status: 'forward', direction: 'forward', last_updated: '2027-06-20T00:00:00Z' }, now)
        .systemStatus,
    ).toBe('No signal');
    expect(
      readController({ id: 1, operational_status: 'stopped', direction: 'stopped', communication_status: 'offline' }, now).systemStatus,
    ).toBe('No signal');
    expect(
      readController({ id: 1, operational_status: 'low-pressure-shutdown', direction: 'stopped', voltage: null, pressure: 1 }, now),
    ).toMatchObject({ statusTone: 'fault', pressurePsi: null });
    expect(statusLabelFor('new-thing')).toEqual({ label: 'New Thing', tone: 'info' });
  });
  it('signs in with client credentials and pages controllers', async () => {
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push([url, opts.method || 'GET', opts.headers.Authorization]);
      if (url.endsWith('/connect/token')) {
        expect(String(opts.body)).toContain('grant_type=client_credentials');
        return jsonRes({ access_token: 'tok' });
      }
      return jsonRes({ items: [{ id: 'A', name: 'Pivot A', operational_status: 'stopped', direction: 'stopped' }] });
    };
    const a = createIrrigationAdapter('fieldnet', { env: { FIELDNET_CLIENT_ID: 'id', FIELDNET_CLIENT_SECRET: 'sec' }, fetchImpl });
    expect(await a.listDevices()).toEqual([{ externalId: 'A', name: 'Pivot A' }]);
    expect(calls[1]).toEqual(['https://v2.api.myfieldnet.com/irrigation-controllers?page=1&page-size=100', 'GET', 'Bearer tok']);
    const st = await a.readStatus([{ externalId: 'A' }, { externalId: 'gone' }]);
    expect(st.get('A').systemStatus).toBe('Stopped');
    expect(st.get('gone').statusLabel).toBe('Not in FieldNET');
  });
  it('explains missing credentials', async () => {
    await expect(createIrrigationAdapter('fieldnet', { env: {} }).testConnection()).rejects.toThrow(/FIELDNET_CLIENT_ID/);
  });
});

describe('BaseStation3 / AgSense', () => {
  it('labels stops and faults', () => {
    expect(stopLabel({ running: false, shutDownFault: 'Shutdown: SIS , Command' })).toEqual({
      statusLabel: 'Stopped: SIS/Command',
      statusTone: null,
    });
    expect(stopLabel({ running: false, shutDownFault: 'Shutdown: Low Pressure' })).toEqual({ statusLabel: 'Low PSI', statusTone: 'fault' });
    expect(stopLabel({ running: true, direction: 'Reverse', wet: true })).toEqual({ statusLabel: 'Reverse Wet', statusTone: null });
  });
  it('reads a pivot panel and an AgSense panel', () => {
    const pv = readPanel(
      {
        PivotBasicStatus: {
          PivotName: 'Home 1',
          SystemStatus: 'Running',
          WaterMode: 'Wet',
          Direction: 'Forward',
          CurrentPosition: '45.0',
          PercentTimer: '50',
          StatusDate: '07/01/2027 10:00:00 AM',
        },
        PivotSupplementaryStates: { CurrentPressure: '32' },
        MachineLength: '1290.4',
      },
      { externalId: 'g1' },
    );
    expect(pv).toMatchObject({
      name: 'Home 1',
      systemStatus: 'Running',
      wet: true,
      angle: 45,
      percentTimer: 50,
      pressurePsi: 32,
      lengthFt: 1290.4,
      statusLabel: 'Forward Wet',
    });
    const ag = readPanel(
      {
        AgSenseBasicStatus: { StatusDate: '01/01/2020 10:00:00 AM', Water: 'on' },
        AgSenseSupplementaryStates: { SystemStatus: 'Running' },
      },
      { externalId: 'g2' },
    );
    expect(ag).toMatchObject({ systemStatus: 'No signal', running: false, statusLabel: 'No Signal' });
    expect(() => readPanel({}, {})).toThrow(/Unrecognised/);
  });
  it('logs in with the Securitytoken header and reads panels', async () => {
    const seen = [];
    const fetchImpl = async (url, opts) => {
      seen.push([url, opts.headers.Securitytoken]);
      if (url.endsWith('/User/Login')) return jsonRes({ UserId: 'u1' }, { securitytoken: 'st' });
      return jsonRes({ PivotBasicStatus: { SystemStatus: 'Stopped' }, PivotSupplementaryStates: {} });
    };
    const a = createIrrigationAdapter('basestation', {
      env: { BASESTATION_API_BASE: 'http://farm.test/bs3/', BASESTATION_USERNAME: 'u', BASESTATION_PASSWORD: 'p' },
      fetchImpl,
    });
    const st = await a.readStatus([{ externalId: 'g1' }]);
    expect(st.get('g1').systemStatus).toBe('Stopped');
    expect(seen[1]).toEqual(['http://farm.test/bs3/deviceconfigurationservice.svc/GetUniversalPanel/g1', 'st']);
  });
});

describe('simulator', () => {
  it('returns demo pivots', async () => {
    const a = createIrrigationAdapter('simulator');
    const devices = await a.listDevices();
    expect(devices).toHaveLength(4);
    const st = await a.readStatus(devices);
    expect(st.get('SIM-1').source).toBe('simulator');
    expect(createIrrigationAdapter('none')).toBeNull();
  });
});
