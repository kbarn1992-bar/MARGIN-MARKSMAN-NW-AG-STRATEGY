import Link from 'next/link';
import { notFound } from 'next/navigation';
import Flash from '../../../../components/flash.js';
import { config, db, farmToday } from '../../../../../lib/runtime.js';
import { PotatoError, bayView } from '../../../../../lib/potato/service.js';
import { cwt, daysSince, deltaStatus, formatRanges, latestByPipe, pct } from '../../../../../lib/potato/math.js';
import { BayForm, LEVEL_PILL } from '../../parts.js';
import {
  addCheckAction,
  addLoadAction,
  addTempAction,
  addTreatmentAction,
  logPipesAction,
  removeBayAction,
  removeEntryAction,
  removeLotAction,
  saveLotAction,
} from '../../actions.js';

function Remove({ bayId, collection, id, label = 'Remove' }) {
  return (
    <form action={removeEntryAction} style={{ display: 'inline' }}>
      <input type="hidden" name="bayId" value={bayId} />
      <input type="hidden" name="collection" value={collection} />
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="link">
        {label}
      </button>
    </form>
  );
}

function Stat({ label, value, sub }) {
  return (
    <div className="card" style={{ margin: 0 }}>
      <div className="sub">{label}</div>
      <div style={{ fontSize: 24, fontWeight: 700 }}>{value}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  );
}

function LotFields({ lot = {} }) {
  return (
    <>
      <label className="f">
        Field / lot
        <input name="name" defaultValue={lot.name} placeholder="e.g. Home 12" required />
      </label>
      <label className="f">
        Variety
        <input name="variety" defaultValue={lot.variety} list="varieties" style={{ width: 130 }} />
      </label>
      <label className="f">
        Customer
        <input name="customer" defaultValue={lot.customer} list="customers" style={{ width: 130 }} />
      </label>
      <label className="f">
        Pipes
        <input
          name="pipes"
          defaultValue={lot.pipeRanges ? formatRanges(lot.pipeRanges).replace(/–/g, '-') : ''}
          placeholder="1-26"
          required
          style={{ width: 110 }}
        />
      </label>
      <label className="f">
        Cwt/pipe (if different)
        <input name="cwtPerPipe" inputMode="decimal" defaultValue={lot.cwtPerPipe ?? ''} style={{ width: 110 }} />
      </label>
      <label className="f">
        Measured cwt
        <input name="measuredCwt" inputMode="decimal" defaultValue={lot.measuredCwt ?? ''} placeholder="optional" style={{ width: 110 }} />
      </label>
    </>
  );
}

export default async function BayPage({ params, searchParams }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const store = db();
  let view;
  try {
    view = await bayView(store, id);
  } catch (error) {
    if (error instanceof PotatoError) notFound();
    throw error;
  }
  const { bay, site, lots, pipeLogs, loads, temps, series, checks, treatments, stats } = view;
  const cfg = config().potatoStorage;
  const today = farmToday();
  const [sites, allLots] = await Promise.all([store.list('storageSites'), store.list('storageLots')]);
  const varieties = [...new Set(allLots.map((l) => l.variety).filter(Boolean))].sort();
  const customers = [...new Set(allLots.map((l) => l.customer).filter(Boolean))].sort();
  const lotName = Object.fromEntries(lots.map((l) => [l.id, l.name]));
  const recent = series.slice(-14).reverse();
  const lastDelta = [...series].reverse().find((r) => r.delta !== null);
  const lastStatus = lastDelta && deltaStatus(lastDelta.delta, daysSince(bay.fillDate, lastDelta.date), cfg.tempTargets);
  const hidden = <input type="hidden" name="bayId" value={bay.id} />;

  return (
    <>
      <Flash sp={sp} />
      <p className="sub">
        <Link href="/potato">Potato storage</Link> · {site?.name}
      </p>
      <h1>
        {bay.name} {bay.building && <span className="sub">· {bay.building}</span>}
      </h1>
      <p className="sub">
        {bay.pipeCount ? `${bay.pipeCount} pipes` : 'pipe count not set'} ·{' '}
        {bay.cwtPerPipe ? `${cwt(bay.cwtPerPipe)} cwt/pipe` : 'cwt/pipe not set'} · {bay.pileHeight || 18} ft pile · filled{' '}
        {bay.fillDate || '—'}
        {bay.season && ` · season ${bay.season}`}
      </p>

      <datalist id="varieties">
        {varieties.map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>
      <datalist id="customers">
        {customers.map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>
      <datalist id="products">
        {cfg.products.map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>

      <div className="grid" style={{ marginBottom: 16 }}>
        <Stat
          label="In storage"
          value={`${cwt(stats.currentCwt)} cwt`}
          sub={`of ${cwt(stats.capacityCwt)} capacity · ${pct(stats.capacityCwt ? stats.fillPct : null)} full`}
        />
        <Stat label="Run out (from pipes)" value={`${cwt(stats.runOut)} cwt`} sub={`${cwt(stats.loggedOut)} cwt in logged loads`} />
        <Stat
          label="Shrink"
          value={stats.hasShrink ? pct(stats.shrinkPct, 1) : '—'}
          sub={stats.hasShrink ? `${cwt(stats.shrinkCwt)} cwt of ${cwt(stats.baseCwt)} put in` : 'Log loads out to see shrink'}
        />
        <Stat
          label="Top − bottom"
          value={lastDelta ? `${lastDelta.delta > 0 ? '+' : ''}${lastDelta.delta}°F` : '—'}
          sub={lastDelta ? `${lastDelta.date} · ${lastStatus?.note}` : 'Log top and bottom temps'}
        />
      </div>

      <div className="card">
        <h2>Fields in this bay</h2>
        {lots.length === 0 ? (
          <p className="sub">No fields yet. Add each field or lot stored here and the pipes it fills.</p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Field</th>
                  <th>Variety</th>
                  <th>Customer</th>
                  <th>Pipes</th>
                  <th className="num">Full pipes</th>
                  <th className="num">Put in</th>
                  <th className="num">In storage</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lots.map((lot) => {
                  const s = stats.lots[lot.id];
                  return (
                    <tr key={lot.id}>
                      <td>
                        <b>{lot.name}</b>
                      </td>
                      <td>{lot.variety || '—'}</td>
                      <td>{lot.customer || '—'}</td>
                      <td>{formatRanges(lot.pipeRanges)}</td>
                      <td className="num">
                        {s.pipesFull} / {s.pipeCount}
                      </td>
                      <td className="num">
                        {cwt(s.baseCwt)}
                        {s.measuredCwt !== null && <div className="sub">measured</div>}
                      </td>
                      <td className="num">{cwt(s.currentCwt)}</td>
                      <td>
                        <details>
                          <summary>Edit</summary>
                          <form action={saveLotAction} className="row" style={{ marginTop: 8 }}>
                            {hidden}
                            <input type="hidden" name="id" value={lot.id} />
                            <LotFields lot={lot} />
                            <button type="submit">Save</button>
                          </form>
                          <form action={removeLotAction} style={{ marginTop: 8 }}>
                            {hidden}
                            <input type="hidden" name="id" value={lot.id} />
                            <button type="submit" className="danger">
                              Remove field and its pipe log
                            </button>
                          </form>
                        </details>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <h3>Add a field</h3>
        <form action={saveLotAction} className="row">
          {hidden}
          <LotFields />
          <button className="primary" type="submit">
            Add field
          </button>
        </form>
      </div>

      {lots.length > 0 && (
        <div className="card">
          <h2>Pipe log</h2>
          <p className="sub">Every pipe starts full. Mark pipes hauled out as the pile is run, or full again if they’re refilled.</p>
          <form action={logPipesAction} className="row">
            {hidden}
            <label className="f">
              Field
              <select name="lotId">
                {lots.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({formatRanges(l.pipeRanges)})
                  </option>
                ))}
              </select>
            </label>
            <label className="f">
              What happened
              <select name="type">
                <option value="haul">Hauled out (empty)</option>
                <option value="fill">Filled (full)</option>
              </select>
            </label>
            <label className="f">
              Pipes
              <input name="pipes" placeholder="1-5" required style={{ width: 100 }} />
            </label>
            <label className="f">
              Date
              <input type="date" name="date" defaultValue={today} required />
            </label>
            <label className="f">
              Note
              <input name="note" placeholder="optional" />
            </label>
            <button className="primary" type="submit">
              Log pipes
            </button>
          </form>
          {pipeLogs.length > 0 && (
            <table style={{ marginTop: 10 }}>
              <tbody>
                {pipeLogs.slice(0, 50).map((l) => (
                  <tr key={l.id}>
                    <td>{l.date}</td>
                    <td>{lotName[l.lotId] || '—'}</td>
                    <td>
                      <span className={`pill ${l.type === 'haul' ? 'warn' : 'ok'}`}>{l.type === 'haul' ? 'hauled' : 'filled'}</span> pipes{' '}
                      {formatRanges(l.ranges)}
                    </td>
                    <td className="sub">{l.note}</td>
                    <td>
                      <Remove bayId={bay.id} collection="storagePipeLogs" id={l.id} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      <div className="card">
        <h2>Loads out</h2>
        <p className="sub">Actual weights hauled from this bay. Shrink = estimated run out from pipes − logged loads.</p>
        <form action={addLoadAction} className="row">
          {hidden}
          <label className="f">
            Date
            <input type="date" name="date" defaultValue={today} required />
          </label>
          <label className="f">
            Cwt
            <input name="cwt" inputMode="decimal" required style={{ width: 110 }} />
          </label>
          <label className="f">
            Destination
            <input name="dest" list="customers" />
          </label>
          <label className="f">
            Ticket #
            <input name="ticket" style={{ width: 110 }} />
          </label>
          <button className="primary" type="submit">
            Log load
          </button>
        </form>
        {loads.length > 0 && (
          <table style={{ marginTop: 10 }}>
            <thead>
              <tr>
                <th>Date</th>
                <th>Destination</th>
                <th>Ticket</th>
                <th className="num">Cwt</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {loads.map((l) => (
                <tr key={l.id}>
                  <td>{l.date}</td>
                  <td>{l.dest || '—'}</td>
                  <td>{l.ticket || '—'}</td>
                  <td className="num">{cwt(l.cwt)}</td>
                  <td>
                    <Remove bayId={bay.id} collection="storageLoads" id={l.id} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2>Pile temperatures</h2>
        <p className="sub">
          Log top and bottom readings (°F) at any pipe. Top − bottom is checked against your target of about {cfg.tempTargets.targetDeltaF}
          °F, with a wider allowance for the first {cfg.tempTargets.curingDays} days after fill.
        </p>
        <form action={addTempAction} className="row">
          {hidden}
          <label className="f">
            Date
            <input type="date" name="date" defaultValue={today} required />
          </label>
          <label className="f">
            Pipe #
            <input name="pipe" inputMode="numeric" required style={{ width: 80 }} />
          </label>
          <label className="f">
            Position
            <select name="position">
              <option>Top</option>
              <option>Bottom</option>
            </select>
          </label>
          <label className="f">
            Temp °F
            <input name="temp" inputMode="decimal" required style={{ width: 90 }} />
          </label>
          <button className="primary" type="submit">
            Log temp
          </button>
        </form>
        {recent.length > 0 && (
          <div className="grid" style={{ marginTop: 10 }}>
            <div>
              <h3>Recent days</h3>
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th className="num">Top</th>
                    <th className="num">Bottom</th>
                    <th>Top − bottom</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((r) => {
                    const st = r.delta !== null && deltaStatus(r.delta, daysSince(bay.fillDate, r.date), cfg.tempTargets);
                    return (
                      <tr key={r.date}>
                        <td>{r.date}</td>
                        <td className="num">{r.top ?? '—'}</td>
                        <td className="num">{r.bottom ?? '—'}</td>
                        <td>
                          {st ? (
                            <span className={`pill ${LEVEL_PILL[st.level]}`} title={st.note}>
                              {r.delta > 0 ? '+' : ''}
                              {r.delta}°F
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div>
              <h3>Latest by pipe</h3>
              <table>
                <thead>
                  <tr>
                    <th>Pipe</th>
                    <th className="num">Top</th>
                    <th className="num">Bottom</th>
                    <th className="num">Δ</th>
                  </tr>
                </thead>
                <tbody>
                  {latestByPipe(temps).map((r) => (
                    <tr key={r.pipe}>
                      <td>{r.pipe}</td>
                      <td className="num">{r.top ? `${r.top.temp} (${r.top.date.slice(5)})` : '—'}</td>
                      <td className="num">{r.bottom ? `${r.bottom.temp} (${r.bottom.date.slice(5)})` : '—'}</td>
                      <td className="num">{r.delta ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {temps.length > 0 && (
          <details style={{ marginTop: 10 }}>
            <summary>All readings ({temps.length})</summary>
            <table>
              <tbody>
                {temps.slice(0, 200).map((t) => (
                  <tr key={t.id}>
                    <td>{t.date}</td>
                    <td>pipe {t.pipe}</td>
                    <td>{t.position}</td>
                    <td className="num">{t.temp}°F</td>
                    <td>
                      <Remove bayId={bay.id} collection="storageTemps" id={t.id} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
      </div>

      <div className="card">
        <h2>Storage checks</h2>
        <form action={addCheckAction} style={{ display: 'grid', gap: 10 }}>
          {hidden}
          <div className="row">
            <label className="f">
              Date
              <input type="date" name="date" defaultValue={today} required />
            </label>
            <label className="f">
              Checked by
              <input name="inspector" />
            </label>
          </div>
          <table>
            <tbody>
              {cfg.checklist.map((item, i) => (
                <tr key={item}>
                  <td>{item}</td>
                  <td>
                    <label>
                      <input type="radio" name={`r${i}`} value="ok" /> OK
                    </label>{' '}
                    <label>
                      <input type="radio" name={`r${i}`} value="issue" /> Issue
                    </label>{' '}
                    <label className="sub">
                      <input type="radio" name={`r${i}`} value="" defaultChecked /> not checked
                    </label>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <label className="f">
            Notes
            <textarea name="notes" rows={2} />
          </label>
          <button className="primary" type="submit">
            Save check
          </button>
        </form>
        {checks.length > 0 && (
          <table style={{ marginTop: 10 }}>
            <tbody>
              {checks.slice(0, 30).map((c) => {
                const issues = Object.entries(c.results || {}).filter(([, v]) => v === 'issue');
                const oks = Object.values(c.results || {}).filter((v) => v === 'ok').length;
                return (
                  <tr key={c.id}>
                    <td>{c.date}</td>
                    <td>{c.inspector || '—'}</td>
                    <td>
                      {issues.length ? (
                        issues.map(([k]) => (
                          <span key={k} className="pill bad" style={{ marginRight: 4 }}>
                            {k}
                          </span>
                        ))
                      ) : (
                        <span className="pill ok">{oks} OK</span>
                      )}
                    </td>
                    <td className="sub">{c.notes}</td>
                    <td>
                      <Remove bayId={bay.id} collection="storageChecks" id={c.id} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2>Sprout inhibitor and treatments</h2>
        <form action={addTreatmentAction} className="row">
          {hidden}
          <label className="f">
            Date
            <input type="date" name="date" defaultValue={today} required />
          </label>
          <label className="f">
            Applied to
            <select name="lotId">
              <option value="">Whole bay</option>
              {lots.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label className="f">
            Product
            <input name="product" list="products" required />
          </label>
          <label className="f">
            Rate
            <input name="rate" style={{ width: 80 }} />
          </label>
          <label className="f">
            Unit
            <input name="rateUnit" placeholder="ppm, oz/cwt…" style={{ width: 110 }} />
          </label>
          <label className="f">
            Applicator
            <input name="applicator" />
          </label>
          <button className="primary" type="submit">
            Log treatment
          </button>
        </form>
        {treatments.length > 0 && (
          <table style={{ marginTop: 10 }}>
            <thead>
              <tr>
                <th>Date</th>
                <th>Applied to</th>
                <th>Product</th>
                <th>Rate</th>
                <th>Applicator</th>
                <th className="num">Cwt treated</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {treatments.map((t) => (
                <tr key={t.id}>
                  <td>{t.date}</td>
                  <td>{t.lotId ? lotName[t.lotId] || 'removed field' : 'Whole bay'}</td>
                  <td>{t.product}</td>
                  <td>
                    {t.rate} {t.rateUnit}
                  </td>
                  <td>{t.applicator || '—'}</td>
                  <td className="num">{cwt(t.cwtTreated)}</td>
                  <td>
                    <Remove bayId={bay.id} collection="storageTreatments" id={t.id} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <details className="card">
        <summary>
          <b>Edit or remove this bay</b>
        </summary>
        <div style={{ marginTop: 10, maxWidth: 560 }}>
          <BayForm sites={sites} bay={bay} today={today} />
          <form action={removeBayAction} style={{ marginTop: 12 }}>
            {hidden}
            <button type="submit" className="danger">
              Remove bay (only when it has no fields)
            </button>
          </form>
        </div>
      </details>
    </>
  );
}
