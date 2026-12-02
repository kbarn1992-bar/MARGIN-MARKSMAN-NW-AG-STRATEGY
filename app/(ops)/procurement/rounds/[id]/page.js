import Link from 'next/link';
import { notFound } from 'next/navigation';
import { config, db, farmName, farmToday } from '../../../../../lib/runtime.js';
import { UNITS, UNIT_LABEL } from '../../../../../lib/procurement/bid-format.js';
import { fmt$, isRoundOpen } from '../../../../../lib/procurement/price-math.js';
import { awardsMailto, inviteMailto, linkUrl, listLinks, roundComparison } from '../../../../../lib/procurement/bids.js';
import { awardAction, createLinkAction, manualQuoteAction, publishAction, setStatusAction, turnOffLinkAction } from '../../actions.js';
import CopyButton from '../../../../components/copy-button.js';
import Flash from '../../../../components/flash.js';

const when = (ms, timeZone) =>
  ms ? new Date(ms).toLocaleString('en-US', { timeZone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : null;
const pct = (d) => (d ? `${Math.round(d * 1000) / 10}%` : '');

export default async function RoundPage({ params, searchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const store = db();
  const round = await store.get('bidRounds', id);
  if (!round) notFound();
  const cfg = config();
  const name = farmName();
  const [links, cmp] = await Promise.all([listLinks(store, id), roundComparison(store, id)]);
  const open = isRoundOpen(round, farmToday());
  const base = cfg.appBaseUrl;

  const awardsBySeller = {};
  for (const r of cmp.rows) {
    if (!r.awarded) continue;
    (awardsBySeller[r.awarded.seller] ||= []).push({
      name: r.line.name,
      volume: r.commit,
      unit: r.line.volUnit,
      price: r.awarded.price,
      priceUnit: r.awarded.unit,
      discount: r.awarded.discount,
    });
  }

  return (
    <>
      <Flash sp={sp} />
      <p className="sub">
        <Link href={`/procurement?season=${encodeURIComponent(round.season)}`}>← {round.season} procurement</Link>
      </p>
      <h1>{round.title}</h1>
      <p className="sub">
        {round.lineIds.length} products{round.due ? ` · prices due ${round.due}` : ''} ·{' '}
        <span className={`pill ${open ? 'ok' : ''}`}>{open ? 'open' : 'closed'}</span>
        {round.awardsPublished && <span className="pill">awards published</span>}
      </p>

      <div className="card">
        <h2>Vendor links</h2>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Vendor</th>
                <th>Email</th>
                <th>Opened</th>
                <th>Submitted</th>
                <th className="num">Priced</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {links.map((l) => (
                <tr key={l.id}>
                  <td>
                    <b>{l.seller}</b>
                    {l.contact && <div className="sub">{l.contact}</div>}
                  </td>
                  <td>{l.email || <span className="muted">—</span>}</td>
                  <td>{when(l.openedAt, cfg.client.timezone) || <span className="muted">not yet</span>}</td>
                  <td>{when(l.submittedAt, cfg.client.timezone) || <span className="muted">not yet</span>}</td>
                  <td className="num">
                    {l.priced} / {round.lineIds.length}
                  </td>
                  <td>
                    <div className="row">
                      <a className="btn" href={inviteMailto({ link: l, round, farmName: name, baseUrl: base })}>
                        Email link
                      </a>
                      <CopyButton text={linkUrl(base, l.code)} />
                      <a className="btn" href={`/bid/${l.code}`} target="_blank" rel="noreferrer">
                        Open
                      </a>
                      {round.awardsPublished && (
                        <a
                          className="btn"
                          href={awardsMailto({ link: l, round, farmName: name, baseUrl: base, awards: awardsBySeller[l.seller] || [] })}
                        >
                          Email awards{awardsBySeller[l.seller] ? ` (${awardsBySeller[l.seller].length})` : ''}
                        </a>
                      )}
                      <form action={turnOffLinkAction}>
                        <input type="hidden" name="roundId" value={round.id} />
                        <input type="hidden" name="linkId" value={l.id} />
                        <button className="danger" type="submit" title="Turn this link off">
                          Turn off
                        </button>
                      </form>
                    </div>
                  </td>
                </tr>
              ))}
              {!links.length && (
                <tr>
                  <td colSpan={6} className="muted">
                    No vendor links yet. Add one below.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <form action={createLinkAction} className="row" style={{ marginTop: 10 }}>
          <input type="hidden" name="roundId" value={round.id} />
          <label className="f">
            Vendor
            <input name="seller" required placeholder="Company" />
          </label>
          <label className="f">
            Email
            <input name="email" type="email" />
          </label>
          <label className="f">
            Contact name
            <input name="contact" />
          </label>
          <button className="primary" type="submit">
            Make link
          </button>
        </form>
        <p className="sub">“Email link” opens your own mail app with the invite filled in. Nothing is emailed by the server.</p>
      </div>

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>Bids</h2>
          <div className="row">
            <a className="btn" href={`/procurement/rounds/${round.id}/csv`}>
              Download CSV
            </a>
            <form action={setStatusAction}>
              <input type="hidden" name="roundId" value={round.id} />
              <input type="hidden" name="status" value={round.status === 'closed' ? 'open' : 'closed'} />
              <button type="submit">{round.status === 'closed' ? 'Reopen bidding' : 'Close bidding'}</button>
            </form>
            <form action={publishAction}>
              <input type="hidden" name="roundId" value={round.id} />
              <input type="hidden" name="publish" value={round.awardsPublished ? '0' : '1'} />
              <button
                className={round.awardsPublished ? '' : 'primary'}
                type="submit"
                disabled={!round.awardsPublished && !cmp.awardedCount}
              >
                {round.awardsPublished ? 'Unpublish awards' : `Publish awards (${cmp.awardedCount})`}
              </button>
            </form>
          </div>
        </div>
        <p className="sub">
          Prices are compared per gallon or pound after discount. Award one seller per product; awarded total at committed volume:{' '}
          <b>{fmt$(cmp.awardTotal)}</b>
        </p>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>Seller</th>
                <th className="num">Price</th>
                <th className="num">Disc.</th>
                <th className="num">Net / base</th>
                <th>Alternative / note</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {cmp.rows.map((r) =>
                r.offers.length ? (
                  r.offers.map((o, i) => (
                    <tr key={o.id} className={o.award ? 'awarded' : r.best && o.id === r.best.id ? 'best' : ''}>
                      <td>
                        {i === 0 && (
                          <>
                            <b>{r.line.name}</b>
                            <div className="sub">
                              {r.line.class} · commit {r.commit ?? '—'} {UNIT_LABEL[r.line.volUnit]}
                            </div>
                          </>
                        )}
                      </td>
                      <td>
                        {o.seller} <span className="muted">{o.source === 'Manual' ? '(manual)' : ''}</span>
                      </td>
                      <td className="num">
                        {fmt$(o.price)}/{UNIT_LABEL[o.unit]}
                      </td>
                      <td className="num">{pct(o.discount)}</td>
                      <td className="num">{o.net !== null ? `${fmt$(o.net, 3)}/${o.baseUnit || 'unit'}` : '—'}</td>
                      <td className="sub">{[o.altProduct && `Alt: ${o.altProduct}`, o.note].filter(Boolean).join(' · ')}</td>
                      <td>
                        <form action={awardAction}>
                          <input type="hidden" name="roundId" value={round.id} />
                          <input type="hidden" name="quoteId" value={o.id} />
                          <input type="hidden" name="award" value={o.award ? '0' : '1'} />
                          <button type="submit" className={o.award ? 'primary' : ''}>
                            {o.award ? 'Awarded ✓' : 'Award'}
                          </button>
                        </form>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr key={r.line.id}>
                    <td>
                      <b>{r.line.name}</b>
                      <div className="sub">{r.line.class}</div>
                    </td>
                    <td colSpan={6} className="muted">
                      No prices yet
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
        <details style={{ marginTop: 12 }}>
          <summary>Add a price that came in by phone or email</summary>
          <form action={manualQuoteAction} className="row" style={{ marginTop: 8 }}>
            <input type="hidden" name="roundId" value={round.id} />
            <label className="f">
              Product
              <select name="lineId">
                {cmp.rows.map((r) => (
                  <option key={r.line.id} value={r.line.id}>
                    {r.line.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="f">
              Seller
              <input name="seller" required />
            </label>
            <label className="f">
              Price $<input name="price" inputMode="decimal" required style={{ width: 90 }} />
            </label>
            <label className="f">
              per
              <select name="unit">
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {UNIT_LABEL[u]}
                  </option>
                ))}
              </select>
            </label>
            <label className="f">
              Discount %<input name="discount" inputMode="decimal" style={{ width: 80 }} />
            </label>
            <label className="f">
              Note
              <input name="note" />
            </label>
            <button type="submit">Add price</button>
          </form>
        </details>
      </div>
    </>
  );
}
