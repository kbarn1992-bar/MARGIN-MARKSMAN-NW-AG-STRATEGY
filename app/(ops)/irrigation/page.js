import { config, db, farmToday, irrigation } from '../../../lib/runtime.js';
import { PROVIDERS } from '../../../lib/irrigation/adapters/index.js';
import { addDaysIso, mondayIso } from '../../../lib/irrigation/et.js';
import { fetchOpenMeteo, weekView } from '../../../lib/irrigation/service.js';
import { deletePivotAction, importDevicesAction, savePivotAction, saveScheduleAction, suggestAction } from './actions.js';
import Flash from '../../components/flash.js';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const cached = (url, opts) => fetch(url, { ...opts, next: { revalidate: 10800 } });

export default async function Irrigation({ searchParams }) {
  const sp = await searchParams;
  const cfg = config();
  const today = farmToday();
  const week = mondayIso(/^\d{4}-\d{2}-\d{2}$/.test(sp.week || '') ? sp.week : today);
  const store = db();
  const adapter = irrigation();

  let statuses = new Map();
  let statusError = null;
  const pivots = await store.list('pivots');
  if (adapter && pivots.length) {
    try {
      statuses = await adapter.readStatus(pivots.filter((p) => p.externalId && p.provider === adapter.id));
    } catch (e) {
      statusError = e.message;
    }
  }
  const view = await weekView(store, {
    weekStart: week,
    cfg,
    today,
    statuses,
    weather: (lat, lng) => fetchOpenMeteo({ lat, lng, today, fetchImpl: cached }),
  });
  const fields = await store.list('fields');

  return (
    <>
      <Flash sp={sp} />
      <h1>Irrigation</h1>
      <p className="sub">
        Provider: <b>{PROVIDERS[cfg.irrigationProvider]?.label || 'none yet (set IRRIGATION_PROVIDER on Setup)'}</b>. Pivot status is read
        only; schedules are planned here and run by the crew or the provider’s app.
      </p>
      {statusError && <div className="notice err">Couldn’t read pivot status: {statusError}</div>}

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>Week of {view.weekStart}</h2>
          <div className="row">
            <a className="btn" href={`/irrigation?week=${addDaysIso(week, -7)}`}>
              ← Prev
            </a>
            <a className="btn" href="/irrigation">
              This week
            </a>
            <a className="btn" href={`/irrigation?week=${addDaysIso(week, 7)}`}>
              Next →
            </a>
          </div>
        </div>
        <p className="sub">
          One mark per half-day (AM starts 8:00, PM 17:00). Scheduled inches = wet hours × GPM × 60 ÷ (27,154 × acres). Colour = scheduled ÷
          crop ET: red under 50%, yellow under 80%, green to 115%, split = more than needed.
        </p>
        <div className="table-scroll">
          <table className="sched">
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}>Pivot</th>
                <th>Status</th>
                {DAYS.map((d, i) => (
                  <th key={d} colSpan={2}>
                    {d}
                    <div className="muted">{addDaysIso(week, i).slice(5)}</div>
                  </th>
                ))}
                <th>Carry</th>
                <th>Sched.</th>
                <th>ET</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {view.rows.map((r) => {
                const formId = `s_${r.pivot.id}`;
                const mark = (day, half) => r.schedule.events.find((e) => e.day === day && e.half === half)?.type || '';
                const st = r.status;
                return (
                  <tr key={r.pivot.id}>
                    <td style={{ textAlign: 'left' }}>
                      <b>{r.pivot.name}</b>
                      <div className="sub">
                        {r.field ? `${r.field.name}${r.field.crop ? ` · ${r.field.crop}` : ''}` : 'no field linked'}
                        {r.acres ? ` · ${r.acres} ac` : ''}
                      </div>
                    </td>
                    <td>
                      {st ? (
                        <span
                          className={`pill ${st.statusTone === 'fault' ? 'bad' : st.running ? 'ok' : st.systemStatus === 'No signal' ? 'warn' : ''}`}
                          title={st.lastUpdated || ''}
                        >
                          {st.statusLabel || st.systemStatus}
                        </span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    {DAYS.map((_, day) =>
                      ['am', 'pm'].map((half) => (
                        <td key={`${day}${half}`}>
                          <select
                            form={formId}
                            name={`m_${day}_${half}`}
                            defaultValue={mark(day, half)}
                            aria-label={`${DAYS[day]} ${half}`}
                          >
                            <option value="" />
                            <option value="on">On</option>
                            <option value="off">Off</option>
                          </select>
                        </td>
                      )),
                    )}
                    <td>
                      <input
                        form={formId}
                        type="checkbox"
                        name="carryOn"
                        defaultChecked={r.schedule.carryOn}
                        title="Already running Monday 00:00"
                      />
                    </td>
                    <td className="num">{r.scheduledIn ?? '—'}</td>
                    <td>
                      <span className={`band band-${r.band}`} title={r.etError || ''}>
                        {r.etIn ?? '—'}
                      </span>
                    </td>
                    <td>
                      <form id={formId} action={saveScheduleAction}>
                        <input type="hidden" name="pivotId" value={r.pivot.id} />
                        <input type="hidden" name="week" value={week} />
                        <button type="submit">Save</button>
                      </form>
                      <form action={suggestAction}>
                        <input type="hidden" name="pivotId" value={r.pivot.id} />
                        <input type="hidden" name="week" value={week} />
                        <button className="link" type="submit" title="Fill this week from the water balance (overwrites the marks)">
                          Suggest
                        </button>
                      </form>
                    </td>
                  </tr>
                );
              })}
              {!view.rows.length && (
                <tr>
                  <td colSpan={20} className="muted" style={{ textAlign: 'left' }}>
                    No pivots yet. Add them below{adapter ? ' or import them from the provider' : ''}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="sub">
          ET = crop factor (Kc curve for the field’s crop and plant date) × reference ET from Open-Meteo ×{' '}
          {cfg.irrigation.alfalfaToGrassRatio} (grass to alfalfa reference). “Suggest” runs a soil water balance (AWC × root zone,{' '}
          {Math.round(cfg.irrigation.managementAllowedDepletion * 100)}% allowed depletion) and writes on/off marks you can edit.
        </p>
      </div>

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>Pivots</h2>
          {adapter && (
            <form action={importDevicesAction}>
              <input type="hidden" name="week" value={week} />
              <button type="submit">Import pivots from {adapter.label}</button>
            </form>
          )}
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Provider ID</th>
                <th>Field</th>
                <th className="num">GPM</th>
                <th className="num">Length ft</th>
                <th className="num">Acres</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {view.rows.map(({ pivot: p, field, acres }) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td className="sub">
                    {p.provider}
                    {p.externalId ? ` · ${p.externalId}` : ''}
                  </td>
                  <td>{field?.name || '—'}</td>
                  <td className="num">{p.gpm ?? '—'}</td>
                  <td className="num">{p.lengthFt ?? '—'}</td>
                  <td className="num">{acres ?? '—'}</td>
                  <td>
                    <details>
                      <summary>Edit</summary>
                      <PivotForm pivot={p} fields={fields} week={week} provider={adapter?.id} />
                      <form action={deletePivotAction}>
                        <input type="hidden" name="id" value={p.id} />
                        <input type="hidden" name="week" value={week} />
                        <button className="danger" type="submit">
                          Remove pivot
                        </button>
                      </form>
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <details style={{ marginTop: 10 }}>
          <summary>
            <b>Add a pivot</b>
          </summary>
          <PivotForm fields={fields} week={week} provider={adapter?.id} />
        </details>
      </div>
    </>
  );
}

function PivotForm({ pivot = {}, fields, week, provider }) {
  return (
    <form action={savePivotAction} className="row" style={{ marginTop: 8 }}>
      {pivot.id && <input type="hidden" name="id" value={pivot.id} />}
      <input type="hidden" name="week" value={week} />
      <input type="hidden" name="provider" value={pivot.provider || provider || 'manual'} />
      <label className="f">
        Name
        <input name="name" required defaultValue={pivot.name} />
      </label>
      <label className="f">
        Provider ID
        <input name="externalId" defaultValue={pivot.externalId || ''} placeholder="FieldNET id / BaseStation GUID" />
      </label>
      <label className="f">
        BaseStation farm ID
        <input name="farmGuid" defaultValue={pivot.farmGuid || ''} placeholder="AgSense only" />
      </label>
      <label className="f">
        Field
        <select name="fieldId" defaultValue={pivot.fieldId || ''}>
          <option value="">—</option>
          {fields.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </label>
      <label className="f">
        GPM
        <input name="gpm" inputMode="decimal" defaultValue={pivot.gpm ?? ''} style={{ width: 80 }} />
      </label>
      <label className="f">
        Length ft
        <input name="lengthFt" inputMode="decimal" defaultValue={pivot.lengthFt ?? ''} style={{ width: 80 }} />
      </label>
      <label className="f">
        Acres (corner)
        <input name="fieldAcres" inputMode="decimal" defaultValue={pivot.fieldAcres ?? ''} style={{ width: 80 }} />
      </label>
      <label className="f">
        Corner machine
        <input type="checkbox" name="hasCornerMachine" defaultChecked={pivot.hasCornerMachine} />
      </label>
      <label className="f">
        Soil AWC in/ft
        <input name="awcInPerFt" inputMode="decimal" defaultValue={pivot.awcInPerFt ?? ''} style={{ width: 70 }} />
      </label>
      <label className="f">
        Root zone ft
        <input name="rootZoneFt" inputMode="decimal" defaultValue={pivot.rootZoneFt ?? ''} style={{ width: 70 }} />
      </label>
      <label className="f">
        Lat
        <input name="lat" inputMode="decimal" defaultValue={pivot.center?.[1] ?? ''} style={{ width: 100 }} />
      </label>
      <label className="f">
        Lng
        <input name="lng" inputMode="decimal" defaultValue={pivot.center?.[0] ?? ''} style={{ width: 100 }} />
      </label>
      <button className="primary" type="submit">
        Save pivot
      </button>
    </form>
  );
}
