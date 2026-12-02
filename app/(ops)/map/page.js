import { agworld, config, db } from '../../../lib/runtime.js';
import { PIN_TYPES } from '../../../lib/map/geo.js';
import MapView from './map-view.js';
import MapImport from './import.js';
import Flash from '../../components/flash.js';
import { addPinAction, deleteFieldAction, deletePinAction, saveFieldAction, syncAgworldAction } from './actions.js';

export default async function FarmMap({ searchParams }) {
  const sp = await searchParams;
  const cfg = config();
  const store = db();
  const [fields, points, pivots] = await Promise.all([store.list('fields'), store.list('farmPoints'), store.list('pivots')]);
  fields.sort(
    (a, b) => String(a.farm || '').localeCompare(String(b.farm || '')) || a.name.localeCompare(b.name, undefined, { numeric: true }),
  );
  const client = agworld();
  let seasons = [];
  let agErr = null;
  if (client) {
    try {
      seasons = await client.seasons();
    } catch (e) {
      agErr = e.message;
    }
  }
  const acres = Math.round(fields.reduce((s, f) => s + (Number(f.acres) || 0), 0));

  return (
    <>
      <Flash sp={sp} />
      <h1>Farm map</h1>
      <p className="sub">
        {fields.length} fields · {acres.toLocaleString()} acres · {points.length} pins · pivot circles drawn for pivots with a center and
        length
      </p>
      <MapView fields={fields} points={points} pivots={pivots} center={cfg.map.center} zoom={cfg.map.zoom} basemap={cfg.map.basemap} />

      <div className="grid" style={{ marginTop: 16 }}>
        <div className="card">
          <h2>Bring in fields</h2>
          <MapImport />
          {client && (
            <form action={syncAgworldAction} className="row" style={{ marginTop: 12 }}>
              <label className="f">
                Agworld season
                <select name="seasonId">
                  {seasons.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" disabled={!seasons.length}>
                Sync fields from Agworld
              </button>
              {agErr && <span className="pill bad">{agErr}</span>}
            </form>
          )}
        </div>
        <div className="card">
          <h2>Add a pin</h2>
          <form action={addPinAction} className="row">
            <label className="f">
              Name
              <input name="name" required />
            </label>
            <label className="f">
              Type
              <select name="type">
                {PIN_TYPES.map((t) => (
                  <option key={t.type}>{t.type}</option>
                ))}
              </select>
            </label>
            <label className="f">
              Lat
              <input name="lat" inputMode="decimal" required style={{ width: 100 }} />
            </label>
            <label className="f">
              Lng
              <input name="lng" inputMode="decimal" required style={{ width: 100 }} />
            </label>
            <button type="submit">Add pin</button>
          </form>
        </div>
      </div>

      <div className="card">
        <h2>Fields</h2>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Farm</th>
                <th>Field</th>
                <th>Crop</th>
                <th>Plant date</th>
                <th className="num">Acres</th>
                <th>Source</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {fields.map((f) => (
                <tr key={f.id}>
                  <td>{f.farm || '—'}</td>
                  <td>
                    <b>{f.name}</b>
                  </td>
                  <td>{f.crop || <span className="muted">—</span>}</td>
                  <td>{f.plantDate || '—'}</td>
                  <td className="num">{f.acres ?? '—'}</td>
                  <td className="sub">{f.source || 'manual'}</td>
                  <td>
                    <details>
                      <summary>Edit</summary>
                      <form action={saveFieldAction} className="row">
                        <input type="hidden" name="id" value={f.id} />
                        <label className="f">
                          Name
                          <input name="name" defaultValue={f.name} />
                        </label>
                        <label className="f">
                          Farm
                          <input name="farm" defaultValue={f.farm || ''} />
                        </label>
                        <label className="f">
                          Crop
                          <input name="crop" defaultValue={f.crop || ''} placeholder="POTATO, CORN, ALFALFA…" />
                        </label>
                        <label className="f">
                          Variety
                          <input name="variety" defaultValue={f.variety || ''} />
                        </label>
                        <label className="f">
                          Plant date
                          <input type="date" name="plantDate" defaultValue={f.plantDate || ''} />
                        </label>
                        <button type="submit">Save</button>
                      </form>
                      <form action={deleteFieldAction}>
                        <input type="hidden" name="id" value={f.id} />
                        <button className="danger" type="submit">
                          Remove field
                        </button>
                      </form>
                    </details>
                  </td>
                </tr>
              ))}
              {!fields.length && (
                <tr>
                  <td colSpan={7} className="muted">
                    No fields yet. Import a KML/KMZ/GeoJSON{client ? ' or sync from Agworld' : ''}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {points.length > 0 && (
        <div className="card">
          <h2>Pins</h2>
          <table>
            <tbody>
              {points.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>{p.type}</td>
                  <td className="num">
                    {p.lat.toFixed(5)}, {p.lng.toFixed(5)}
                  </td>
                  <td>
                    <form action={deletePinAction}>
                      <input type="hidden" name="id" value={p.id} />
                      <button className="link" type="submit">
                        Remove
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
