import Link from 'next/link';
import { config, db, farmToday } from '../../../lib/runtime.js';
import { CLASSES, DEFAULT_ROUND_MESSAGE, UNITS, UNIT_LABEL } from '../../../lib/procurement/bid-format.js';
import { commitOf, forecastOf, isRoundOpen } from '../../../lib/procurement/price-math.js';
import { addLineAction, createRoundAction, deleteLineAction } from './actions.js';
import Flash from '../../components/flash.js';

export default async function Procurement({ searchParams }) {
  const sp = await searchParams;
  const store = db();
  const today = farmToday();
  const [allLines, rounds] = await Promise.all([store.list('bidLines'), store.list('bidRounds')]);
  const seasons = [...new Set([...allLines.map((l) => l.season), ...rounds.map((r) => r.season)])].sort().reverse();
  const season = sp.season || seasons[0] || String(new Date().getFullYear() + 1);
  const lines = allLines.filter((l) => l.season === season).sort((a, b) => a.class.localeCompare(b.class) || a.name.localeCompare(b.name));
  const seasonRounds = rounds.filter((r) => r.season === season);

  return (
    <>
      <Flash sp={sp} />
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Input procurement</h1>
        <form className="row">
          <label className="f">
            Season
            <input name="season" defaultValue={season} list="seasons" style={{ width: 110 }} />
          </label>
          <datalist id="seasons">
            {seasons.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <button type="submit">Go</button>
        </form>
      </div>
      <p className="sub">
        Build the {season} bid list, start a bid round, and send each vendor a private link. Vendors see only the products, your forecast
        volume and the unit, never other vendors or prices.
      </p>

      <div className="card">
        <h2>Bid rounds</h2>
        {seasonRounds.length ? (
          <table>
            <thead>
              <tr>
                <th>Round</th>
                <th>Due</th>
                <th>Products</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {seasonRounds.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link href={`/procurement/rounds/${r.id}`}>{r.title}</Link>
                  </td>
                  <td>{r.due || '—'}</td>
                  <td className="num">{r.lineIds.length}</td>
                  <td>
                    <span className={`pill ${isRoundOpen(r, today) ? 'ok' : ''}`}>{isRoundOpen(r, today) ? 'open' : 'closed'}</span>
                    {r.awardsPublished && <span className="pill">awards sent</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">No rounds yet for {season}.</p>
        )}
        {lines.length > 0 && (
          <details style={{ marginTop: 12 }}>
            <summary>
              <b>Start a bid round…</b>
            </summary>
            <form action={createRoundAction} style={{ display: 'grid', gap: 10, marginTop: 10 }}>
              <input type="hidden" name="season" value={season} />
              <div className="row">
                <label className="f" style={{ flex: 2 }}>
                  Title vendors see
                  <input name="title" required defaultValue={`${season} chemical & fertilizer bid`} />
                </label>
                <label className="f">
                  Prices due
                  <input type="date" name="due" />
                </label>
              </div>
              <label className="f">
                Message to vendors
                <textarea name="message" rows={2} defaultValue={DEFAULT_ROUND_MESSAGE} />
              </label>
              <fieldset style={{ border: '1px solid var(--line)', borderRadius: 8 }}>
                <legend className="sub">Products on this round</legend>
                {lines.map((l) => (
                  <label key={l.id} style={{ display: 'block' }}>
                    <input type="checkbox" name="lineIds" value={l.id} defaultChecked /> {l.name} <span className="muted">· {l.class}</span>
                  </label>
                ))}
              </fieldset>
              <div>
                <button className="primary" type="submit">
                  Save round
                </button>
              </div>
            </form>
          </details>
        )}
      </div>

      <div className="card">
        <h2>{season} bid list</h2>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Class</th>
                <th>Product</th>
                <th>AI</th>
                <th className="num">Need</th>
                <th className="num">On hand</th>
                <th className="num">Forecast</th>
                <th className="num">Commit</th>
                <th>Unit</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id}>
                  <td>{l.class}</td>
                  <td>
                    <b>{l.name}</b>
                  </td>
                  <td className="sub">{l.ai || ''}</td>
                  <td className="num">{l.volume ?? '—'}</td>
                  <td className="num">{l.onHand ?? '—'}</td>
                  <td className="num">{forecastOf(l) ?? 'TBD'}</td>
                  <td className="num">{commitOf(l) ?? '—'}</td>
                  <td>{UNIT_LABEL[l.volUnit]}</td>
                  <td>
                    <form action={deleteLineAction}>
                      <input type="hidden" name="id" value={l.id} />
                      <input type="hidden" name="season" value={season} />
                      <button className="link" type="submit" title="Remove from the bid list">
                        Remove
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
              {!lines.length && (
                <tr>
                  <td colSpan={9} className="muted">
                    Nothing on the {season} list yet. Add the first product below.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <form action={addLineAction} className="row" style={{ marginTop: 12 }}>
          <input type="hidden" name="season" value={season} />
          <label className="f">
            Class
            <select name="class" defaultValue="Herbicide">
              {CLASSES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="f" style={{ flex: 2, minWidth: 160 }}>
            Product
            <input name="name" required placeholder="e.g. Roundup PowerMAX 3" />
          </label>
          <label className="f" style={{ flex: 1, minWidth: 120 }}>
            Active ingredient
            <input name="ai" placeholder="optional" />
          </label>
          <label className="f">
            Need
            <input name="volume" inputMode="decimal" style={{ width: 90 }} />
          </label>
          <label className="f">
            On hand
            <input name="onHand" inputMode="decimal" style={{ width: 90 }} />
          </label>
          <label className="f">
            Commit
            <input name="commit" inputMode="decimal" style={{ width: 90 }} placeholder="auto" />
          </label>
          <label className="f">
            Unit
            <select name="volUnit" defaultValue="gal">
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {UNIT_LABEL[u]}
                </option>
              ))}
            </select>
          </label>
          <button className="primary" type="submit">
            Add
          </button>
        </form>
        <p className="sub">Forecast = need − on hand. Commit (what awards promise) = your number, or forecast × 95%.</p>
      </div>
    </>
  );
}
