import Link from 'next/link';
import Flash from '../../components/flash.js';
import { config, db, farmToday } from '../../../lib/runtime.js';
import { yardView } from '../../../lib/potato/service.js';
import { cwt, deltaStatus, daysSince, inventoryBy, pct } from '../../../lib/potato/math.js';
import { removeSiteAction, saveSiteAction } from './actions.js';
import { BayForm, LEVEL_PILL } from './parts.js';

function Inventory({ title, rows }) {
  return (
    <div className="card">
      <h2>{title}</h2>
      {rows.length === 0 ? (
        <p className="sub">Nothing in storage yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>{title.replace('By ', '')}</th>
              <th className="num">Fields</th>
              <th className="num">Put in (cwt)</th>
              <th className="num">In storage (cwt)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td>{r.name}</td>
                <td className="num">{r.lots}</td>
                <td className="num">{cwt(r.baseCwt)}</td>
                <td className="num">{cwt(r.currentCwt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export default async function PotatoStorage({ searchParams }) {
  const sp = await searchParams;
  const cfg = config();
  const today = farmToday();
  const { sites, bays } = await yardView(db());
  const sum = (k) => bays.reduce((s, b) => s + (b.stats[k] || 0), 0);
  const capacity = sum('capacityCwt');
  const current = sum('currentCwt');
  const shrinkBays = bays.filter((b) => b.stats.hasShrink);
  const shrinkCwt = shrinkBays.reduce((s, b) => s + b.stats.shrinkCwt, 0);
  const shrinkBase = shrinkBays.reduce((s, b) => s + b.stats.baseCwt, 0);

  return (
    <>
      <Flash sp={sp} />
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Potato storage</h1>
        {bays.length > 0 && (
          <a className="btn" href="/potato/csv">
            Download inventory CSV
          </a>
        )}
      </div>
      <p className="sub">
        Sites, bays and the fields stored in each bay. Pipe logs track what’s been hauled out, loads give actual weights for shrink, and
        pile temperatures, storage checks and sprout treatments are logged per bay.
      </p>

      {bays.length > 0 && (
        <div className="grid">
          <div className="card">
            <h2>In storage</h2>
            <p className="num" style={{ textAlign: 'left', fontSize: 28, margin: 0 }}>
              {cwt(current)}
            </p>
            <p className="sub">
              cwt of {cwt(capacity)} capacity ({pct(capacity ? current / capacity : null)} full)
            </p>
          </div>
          <div className="card">
            <h2>Shrink</h2>
            <p className="num" style={{ textAlign: 'left', fontSize: 28, margin: 0 }}>
              {shrinkBays.length ? pct(shrinkBase ? shrinkCwt / shrinkBase : null, 1) : '—'}
            </p>
            <p className="sub">
              {shrinkBays.length
                ? `${cwt(shrinkCwt)} cwt across ${shrinkBays.length} bay(s) with loads logged`
                : 'Log loads out to see shrink.'}
            </p>
          </div>
        </div>
      )}

      {sites.length === 0 && <div className="notice">No storage sites yet. Add the first one below, then add its bays.</div>}

      {sites.map(({ site, bays: siteBays }) => (
        <div className="card" key={site.id}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0 }}>
              {site.name} {site.address && <span className="sub">· {site.address}</span>}
            </h2>
            {siteBays.length === 0 && (
              <form action={removeSiteAction}>
                <input type="hidden" name="id" value={site.id} />
                <button type="submit" className="danger">
                  Remove site
                </button>
              </form>
            )}
          </div>
          {siteBays.length === 0 ? (
            <p className="sub">No bays here yet.</p>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Bay</th>
                    <th>Fields</th>
                    <th>Filled</th>
                    <th className="num">Capacity</th>
                    <th className="num">In storage</th>
                    <th className="num">Full</th>
                    <th className="num">Shrink</th>
                    <th>Top − bottom</th>
                    <th>Last check</th>
                  </tr>
                </thead>
                <tbody>
                  {siteBays.map(({ bay, lots, stats, lastDelta, lastCheck }) => {
                    const status =
                      lastDelta && deltaStatus(lastDelta.delta, daysSince(bay.fillDate, lastDelta.date), cfg.potatoStorage.tempTargets);
                    const issues = lastCheck ? Object.values(lastCheck.results || {}).filter((v) => v === 'issue').length : 0;
                    return (
                      <tr key={bay.id}>
                        <td>
                          <Link href={`/potato/bays/${bay.id}`}>
                            <b>{bay.name}</b>
                          </Link>
                          {bay.building && <div className="sub">{bay.building}</div>}
                        </td>
                        <td>
                          {lots.length ? (
                            [...new Set(lots.map((l) => l.variety).filter(Boolean))].join(', ') || `${lots.length}`
                          ) : (
                            <span className="sub">empty</span>
                          )}
                        </td>
                        <td>{bay.fillDate || '—'}</td>
                        <td className="num">{cwt(stats.capacityCwt)}</td>
                        <td className="num">{cwt(stats.currentCwt)}</td>
                        <td className="num">{pct(stats.capacityCwt ? stats.fillPct : null)}</td>
                        <td className="num">{stats.hasShrink ? pct(stats.shrinkPct, 1) : '—'}</td>
                        <td>
                          {lastDelta ? (
                            <span className={`pill ${LEVEL_PILL[status?.level] || ''}`} title={status?.note}>
                              {lastDelta.delta > 0 ? '+' : ''}
                              {lastDelta.delta}°F · {lastDelta.date}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>
                          {lastCheck ? (
                            <>
                              {lastCheck.date} {issues > 0 && <span className="pill bad">{issues} issue(s)</span>}
                              {daysSince(lastCheck.date, today) > 7 && <span className="pill warn">over a week</span>}
                            </>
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
          )}
        </div>
      ))}

      {bays.length > 0 && (
        <div className="grid">
          <Inventory title="By variety" rows={inventoryBy('variety', bays)} />
          <Inventory title="By customer" rows={inventoryBy('customer', bays)} />
        </div>
      )}

      <div className="grid">
        <div className="card">
          <h2>Add a storage site</h2>
          <form action={saveSiteAction} style={{ display: 'grid', gap: 10 }}>
            <label className="f">
              Name
              <input name="name" placeholder="e.g. Home cellars" required />
            </label>
            <label className="f">
              Address
              <input name="address" placeholder="optional" />
            </label>
            <button className="primary" type="submit">
              Add site
            </button>
          </form>
        </div>
        {sites.length > 0 && (
          <div className="card">
            <h2>Add a bay</h2>
            <BayForm sites={sites.map((s) => s.site)} today={today} />
          </div>
        )}
      </div>
    </>
  );
}
