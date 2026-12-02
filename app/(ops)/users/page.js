import Flash from '../../components/flash.js';
import { config, db } from '../../../lib/runtime.js';
import { requireAdmin } from '../../../lib/session.js';
import { ROLES, listUsers } from '../../../lib/users.js';
import { addUserAction, removeUserAction, resetPasswordAction, saveUserAction, setDisabledAction } from './actions.js';

const when = (iso, tz) =>
  iso
    ? new Date(iso).toLocaleString('en-US', { timeZone: tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : 'never';

function RoleSelect({ value }) {
  return (
    <select name="role" defaultValue={value}>
      {Object.keys(ROLES).map((r) => (
        <option key={r} value={r}>
          {r}
        </option>
      ))}
    </select>
  );
}

export default async function Users({ searchParams }) {
  const sp = await searchParams;
  const me = await requireAdmin();
  const users = await listUsers(db());
  const tz = config().client.timezone;

  return (
    <>
      <Flash sp={sp} />
      <h1>Users</h1>
      <p className="sub">
        Everyone signs in with their own username and password. {Object.values(ROLES).join('. ')}. Vendors never need an account: they use
        their bid link.
      </p>

      <div className="card">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>User</th>
                <th>Name and role</th>
                <th>Status</th>
                <th>Last sign-in</th>
                <th>Reset password</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const self = u.id === me.id;
                return (
                  <tr key={u.id}>
                    <td>
                      <b>{u.username}</b>
                      {self && <span className="sub"> (you)</span>}
                    </td>
                    <td>
                      {self ? (
                        <>
                          {u.name} · {u.role}
                        </>
                      ) : (
                        <form action={saveUserAction} className="row">
                          <input type="hidden" name="id" value={u.id} />
                          <input name="name" defaultValue={u.name} placeholder="Name" style={{ width: 140 }} />
                          <RoleSelect value={u.role} />
                          <button type="submit">Save</button>
                        </form>
                      )}
                    </td>
                    <td>
                      <span className={`pill ${u.disabled ? 'bad' : 'ok'}`}>{u.disabled ? 'off' : 'active'}</span>{' '}
                      {u.mustChange && !u.disabled && <span className="pill warn">temporary password</span>}
                      {!self && (
                        <form action={setDisabledAction} style={{ display: 'inline' }}>
                          <input type="hidden" name="id" value={u.id} />
                          <input type="hidden" name="disabled" value={String(!u.disabled)} />
                          <button type="submit" className="link">
                            {u.disabled ? 'Turn on' : 'Turn off'}
                          </button>
                        </form>
                      )}
                    </td>
                    <td>{when(u.lastSignIn, tz)}</td>
                    <td>
                      {self ? (
                        <a href="/account">Change yours</a>
                      ) : (
                        <form action={resetPasswordAction} className="row">
                          <input type="hidden" name="id" value={u.id} />
                          <input
                            type="password"
                            name="password"
                            placeholder="New temporary password"
                            autoComplete="new-password"
                            minLength={10}
                            required
                            style={{ width: 180 }}
                          />
                          <button type="submit">Set</button>
                        </form>
                      )}
                    </td>
                    <td>
                      {!self && (
                        <form action={removeUserAction} className="row">
                          <input type="hidden" name="id" value={u.id} />
                          <label className="sub">
                            <input type="checkbox" name="confirm" /> sure
                          </label>
                          <button type="submit" className="danger">
                            Remove
                          </button>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card" style={{ maxWidth: 560 }}>
        <h2>Add a user</h2>
        <form action={addUserAction} style={{ display: 'grid', gap: 10 }}>
          <label className="f">
            Username
            <input name="username" autoCapitalize="none" autoComplete="off" placeholder="e.g. jsmith" required />
          </label>
          <label className="f">
            Name
            <input name="name" placeholder="Jordan Smith" />
          </label>
          <label className="f">
            Role
            <RoleSelect value="staff" />
          </label>
          <label className="f">
            Temporary password (at least 10 characters; they’ll change it when they first sign in)
            <input type="password" name="password" autoComplete="new-password" minLength={10} required />
          </label>
          <button className="primary" type="submit">
            Add user
          </button>
        </form>
      </div>
    </>
  );
}
