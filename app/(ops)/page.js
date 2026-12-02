import Link from 'next/link';
import { config, db, farmToday } from '../../lib/runtime.js';
import { PROVIDERS } from '../../lib/irrigation/adapters/index.js';
import { isRoundOpen } from '../../lib/procurement/price-math.js';
import { yardView } from '../../lib/potato/service.js';
import { cwt, pct } from '../../lib/potato/math.js';
import Flash from '../components/flash.js';

export default async function Overview({ searchParams }) {
  const sp = await searchParams;
  const cfg = config();
  const store = db();
  const [rounds, fields, pivots, quotes] = await Promise.all([
    store.list('bidRounds'),
    store.list('fields'),
    store.list('pivots'),
    store.list('quotes'),
  ]);
  const today = farmToday();
  const open = rounds.filter((r) => isRoundOpen(r, today));
  const yard = cfg.modules.potatoStorage ? await yardView(store) : null;
  const inStorage = yard ? yard.bays.reduce((s, b) => s + b.stats.currentCwt, 0) : 0;
  const capacity = yard ? yard.bays.reduce((s, b) => s + b.stats.capacityCwt, 0) : 0;
  const acres = Math.round(fields.reduce((s, f) => s + (Number(f.acres) || 0), 0));

  return (
    <>
      <Flash sp={sp} />
      {!cfg.configured && (
        <div className="notice">
          This install is a blank slate. Start on <Link href="/setup">Setup</Link> to name the client, pick storage, irrigation and Agworld.
        </div>
      )}
      <h1>{cfg.client.farmName || 'New client'}</h1>
      <p className="sub">
        {cfg.integrationMode === 'agworld' ? 'Connected to Agworld' : 'Standalone'} · storage: {cfg.storage.provider} · irrigation:{' '}
        {PROVIDERS[cfg.irrigationProvider]?.label || 'not connected'}
      </p>
      <div className="grid">
        {cfg.modules.procurement && (
          <div className="card">
            <h2>Input procurement</h2>
            <p className="num" style={{ textAlign: 'left', fontSize: 28, margin: 0 }}>
              {open.length}
            </p>
            <p className="sub">
              open bid round{open.length === 1 ? '' : 's'} · {quotes.length} price{quotes.length === 1 ? '' : 's'} in
            </p>
            <Link className="btn" href="/procurement">
              Open procurement
            </Link>
          </div>
        )}
        {cfg.modules.irrigation && (
          <div className="card">
            <h2>Irrigation</h2>
            <p className="num" style={{ textAlign: 'left', fontSize: 28, margin: 0 }}>
              {pivots.length}
            </p>
            <p className="sub">pivot{pivots.length === 1 ? '' : 's'} registered</p>
            <Link className="btn" href="/irrigation">
              Open irrigation
            </Link>
          </div>
        )}
        {cfg.modules.map && (
          <div className="card">
            <h2>Farm map</h2>
            <p className="num" style={{ textAlign: 'left', fontSize: 28, margin: 0 }}>
              {fields.length}
            </p>
            <p className="sub">
              field{fields.length === 1 ? '' : 's'} · {acres.toLocaleString()} acres
            </p>
            <Link className="btn" href="/map">
              Open map
            </Link>
          </div>
        )}
        {yard && (
          <div className="card">
            <h2>Potato storage</h2>
            <p className="num" style={{ textAlign: 'left', fontSize: 28, margin: 0 }}>
              {cwt(inStorage)}
            </p>
            <p className="sub">
              cwt in {yard.bays.length} bay{yard.bays.length === 1 ? '' : 's'} · {pct(capacity ? inStorage / capacity : null)} full
            </p>
            <Link className="btn" href="/potato">
              Open storage
            </Link>
          </div>
        )}
      </div>
    </>
  );
}
