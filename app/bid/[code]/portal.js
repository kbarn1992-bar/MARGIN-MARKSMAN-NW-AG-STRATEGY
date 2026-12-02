'use client';
// The vendor's bid page (ported from AIO BidPortal.jsx). Shows only the products the farm is
// asking about, the forecast volume and the unit; the vendor types a price for each (their
// unit, optional discount, a note or an alternative product) and submits. They never see other
// vendors or any other pricing. Once awards are published, the same link shows what the farm
// is committing to buy from them.
import { useEffect, useMemo, useState } from 'react';

const fmtDate = (iso) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
};
const fmtWhen = (ms) =>
  ms ? new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
const money = (n) =>
  n === null || n === undefined || !Number.isFinite(n)
    ? '—'
    : `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (v) => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(String(v).replace(/[$,\s%]/g, ''));
  return Number.isFinite(n) ? n : null;
};
const tons = (v, u) => (u === 'lb' && v >= 2000 ? ` (${Math.round(v / 2000).toLocaleString()} ton)` : '');

export default function BidPortal({ code }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState(null);
  const [openNote, setOpenNote] = useState({});

  function load(d) {
    setData(d);
    const f = {};
    d.lines.forEach((l) => {
      f[l.key] = {
        price: l.mine?.price != null ? String(l.mine.price) : '',
        unit: l.mine?.unit || l.unit || 'gal',
        discount: l.mine?.discount != null ? String(Math.round(l.mine.discount * 1000) / 10) : '',
        note: l.mine?.note || '',
        alt: l.mine?.alt || '',
      };
    });
    setForm(f);
  }

  useEffect(() => {
    fetch(`/api/bid/${encodeURIComponent(code)}`)
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error || 'Couldn’t open this bid.');
        document.title = `${body.farmName} — bid`;
        load(body);
      })
      .catch((e) => setError(e.message));
  }, [code]);

  const filled = useMemo(() => Object.values(form).filter((f) => num(f.price) !== null).length, [form]);
  const set = (k, patch) => setForm((f) => ({ ...f, [k]: { ...f[k], ...patch } }));

  async function submit() {
    setSaving(true);
    setMsg(null);
    const entries = Object.entries(form).map(([key, f]) => ({ key, ...f }));
    try {
      const r = await fetch(`/api/bid/${encodeURIComponent(code)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries }),
      });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error || 'Couldn’t save — try again.');
      load(body);
      setMsg({
        ok: true,
        text: `Thank you — ${body.saved} price${body.saved === 1 ? '' : 's'} received. You can change them here until bidding closes.`,
      });
      window.scrollTo(0, 0);
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setSaving(false);
    }
  }

  if (error)
    return (
      <Shell>
        <div className="card">
          <h2>This link isn’t working</h2>
          <p>{error}</p>
        </div>
      </Shell>
    );
  if (!data)
    return (
      <Shell>
        <div className="card">
          <p>Loading…</p>
        </div>
      </Shell>
    );

  const L = data.unitLabels || {};
  const groups = {};
  data.lines.forEach((l) => (groups[l.class || 'Other'] ||= []).push(l));
  const awardTotal = (data.awards || []).reduce((s, a) => s + (a.est || 0), 0);

  return (
    <Shell farm={data.farmName} seller={data.seller}>
      <div className="card">
        <h1>{data.title}</h1>
        <div className="sub">
          For <b>{data.seller}</b>
          {data.due && (
            <>
              {' '}
              · prices due <b>{fmtDate(data.due)}</b>
            </>
          )}
        </div>
        {data.message && <p>{data.message}</p>}
        <div className={`notice ${data.open ? '' : 'err'}`}>
          {data.open
            ? data.submittedAt
              ? `Your prices were received ${fmtWhen(data.submittedAt)}. You can change them until bidding closes.`
              : 'Enter a price for each product you can supply, then press Submit. Leave a product blank to skip it.'
            : 'Bidding is closed. Thank you.'}
        </div>
        {msg && <div className={`notice ${msg.ok ? 'ok' : 'err'}`}>{msg.text}</div>}
      </div>

      {data.awards && (
        <div className="card">
          <h2>Awarded to {data.seller}</h2>
          <p className="sub">
            The products and volumes {data.farmName} expects to buy from you this season
            {data.publishedAt ? ` (as of ${fmtWhen(data.publishedAt)})` : ''}.
          </p>
          {data.awards.length ? (
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th className="num">Volume</th>
                  <th className="num">Your price</th>
                  <th className="num">Est. $</th>
                </tr>
              </thead>
              <tbody>
                {data.awards.map((a, i) => (
                  <tr key={i}>
                    <td>{a.name}</td>
                    <td className="num">
                      {a.volume != null ? Math.round(a.volume).toLocaleString() : '—'} {L[a.unit] || a.unit}
                      {a.volume != null ? tons(a.volume, a.unit) : ''}
                    </td>
                    <td className="num">
                      {money(a.price)}/{L[a.priceUnit] || a.priceUnit}
                      {a.discount ? ` less ${Math.round(a.discount * 1000) / 10}%` : ''}
                    </td>
                    <td className="num">{money(a.est)}</td>
                  </tr>
                ))}
              </tbody>
              {awardTotal > 0 && (
                <tfoot>
                  <tr>
                    <td>Estimated total</td>
                    <td />
                    <td />
                    <td className="num">
                      <b>{money(awardTotal)}</b>
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          ) : (
            <p>Nothing was awarded to {data.seller} on this bid. Thank you for bidding.</p>
          )}
        </div>
      )}

      {Object.entries(groups).map(([cls, lines]) => (
        <div key={cls} className="card">
          <h2>{cls}</h2>
          {lines.map((l) => {
            const f = form[l.key] || {};
            return (
              <div key={l.key} className={`bp-line${num(f.price) !== null ? ' has' : ''}`}>
                <div className="bp-prod">
                  <b>{l.name}</b>
                  {l.ai && <span>{l.ai}</span>}
                  <span>
                    Forecast: <b>{l.forecast != null ? Math.round(l.forecast).toLocaleString() : 'TBD'}</b> {L[l.unit] || l.unit}
                    {l.forecast != null ? tons(l.forecast, l.unit) : ''}
                  </span>
                </div>
                <div className="bp-inputs">
                  <label className="f">
                    Price $
                    <input
                      inputMode="decimal"
                      disabled={!data.open}
                      value={f.price || ''}
                      placeholder="—"
                      onChange={(e) => set(l.key, { price: e.target.value })}
                    />
                  </label>
                  <label className="f">
                    per
                    <select disabled={!data.open} value={f.unit} onChange={(e) => set(l.key, { unit: e.target.value })}>
                      {data.units.map((u) => (
                        <option key={u} value={u}>
                          {L[u] || u}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="f">
                    Discount %
                    <input
                      inputMode="decimal"
                      disabled={!data.open}
                      value={f.discount || ''}
                      placeholder="0"
                      style={{ width: 70 }}
                      onChange={(e) => set(l.key, { discount: e.target.value })}
                    />
                  </label>
                  <button type="button" onClick={() => setOpenNote((o) => ({ ...o, [l.key]: !o[l.key] }))}>
                    {f.note || f.alt ? 'Note ✓' : '+ Note'}
                  </button>
                </div>
                {(openNote[l.key] || f.note || f.alt) && (
                  <div className="bp-notes">
                    <label className="f">
                      Alternative product you’d offer (optional)
                      <input disabled={!data.open} value={f.alt || ''} onChange={(e) => set(l.key, { alt: e.target.value })} />
                    </label>
                    <label className="f">
                      Note (pack size, terms, availability…)
                      <input disabled={!data.open} value={f.note || ''} onChange={(e) => set(l.key, { note: e.target.value })} />
                    </label>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}

      {data.open && (
        <div className="bp-submit">
          <span>
            {filled} of {data.lines.length} priced
          </span>
          <button className="primary" disabled={saving} onClick={submit}>
            {saving ? 'Sending…' : data.submittedAt ? 'Update my prices' : 'Submit prices'}
          </button>
        </div>
      )}
    </Shell>
  );
}

function Shell({ children, farm, seller }) {
  return (
    <>
      <header className="top">
        <div className="top-in">
          <span className="brand">
            {farm || 'Request for prices'}
            <small>Request for prices{seller ? ` · ${seller}` : ''}</small>
          </span>
        </div>
      </header>
      <main>{children}</main>
      <p className="sub" style={{ textAlign: 'center', padding: '0 16px' }}>
        This page is private to the company it was sent to. Prices you enter are seen only by {farm || 'the farm'}.
      </p>
    </>
  );
}
