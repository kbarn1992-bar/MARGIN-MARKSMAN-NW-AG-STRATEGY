import Flash from '../../components/flash.js';
import { requireOperator } from '../../../lib/session.js';
import { ROLES } from '../../../lib/users.js';
import { changePasswordAction } from './actions.js';

export default async function Account({ searchParams }) {
  const sp = await searchParams;
  const me = await requireOperator();
  return (
    <>
      <Flash sp={sp} />
      <h1>Your account</h1>
      <div className="card">
        <p>
          <b>{me.name || me.username}</b> · username <code>{me.username}</code> · {ROLES[me.role]?.split(':')[0]}
        </p>
      </div>
      <div className="card" style={{ maxWidth: 460 }}>
        <h2>Change password</h2>
        <form action={changePasswordAction} style={{ display: 'grid', gap: 10 }}>
          <label className="f">
            Current password
            <input type="password" name="current" autoComplete="current-password" required />
          </label>
          <label className="f">
            New password (at least 10 characters)
            <input type="password" name="next" autoComplete="new-password" minLength={10} required />
          </label>
          <label className="f">
            New password again
            <input type="password" name="confirm" autoComplete="new-password" minLength={10} required />
          </label>
          <button className="primary" type="submit">
            Change password
          </button>
        </form>
      </div>
    </>
  );
}
