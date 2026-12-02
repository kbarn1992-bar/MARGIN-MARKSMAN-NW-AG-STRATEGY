import { PILE_HEIGHTS } from '../../../lib/potato/math.js';
import { saveBayAction } from './actions.js';

export const LEVEL_PILL = { ok: 'ok', tight: 'warn', wide: 'bad' };

export function BayForm({ sites, bay = {}, today }) {
  return (
    <form action={saveBayAction} style={{ display: 'grid', gap: 10 }}>
      {bay.id && <input type="hidden" name="id" value={bay.id} />}
      <label className="f">
        Site
        <select name="siteId" defaultValue={bay.siteId || sites[0]?.id}>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <div className="row">
        <label className="f">
          Bay name
          <input name="name" defaultValue={bay.name} placeholder="e.g. Bay 3" required />
        </label>
        <label className="f">
          Building
          <input name="building" defaultValue={bay.building} placeholder="optional" />
        </label>
      </div>
      <div className="row">
        <label className="f">
          Pipes in the bay
          <input name="pipeCount" inputMode="numeric" defaultValue={bay.pipeCount ?? ''} style={{ width: 110 }} />
        </label>
        <label className="f">
          Cwt per pipe (18 ft pile)
          <input name="cwtPerPipe" inputMode="decimal" defaultValue={bay.cwtPerPipe ?? ''} style={{ width: 130 }} />
        </label>
        <label className="f">
          Pile height
          <select name="pileHeight" defaultValue={String(bay.pileHeight || 18)}>
            {PILE_HEIGHTS.map((h) => (
              <option key={h} value={h}>
                {h} ft
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="row">
        <label className="f">
          Fill date
          <input type="date" name="fillDate" defaultValue={bay.fillDate || (bay.id ? '' : today)} />
        </label>
        <label className="f">
          Season
          <input
            name="season"
            defaultValue={bay.season || ''}
            placeholder={`${today.slice(0, 4)}–${Number(today.slice(0, 4)) + 1}`}
            style={{ width: 120 }}
          />
        </label>
      </div>
      <button className="primary" type="submit">
        {bay.id ? 'Save bay' : 'Add bay'}
      </button>
    </form>
  );
}
