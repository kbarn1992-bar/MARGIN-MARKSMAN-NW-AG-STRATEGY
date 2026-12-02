'use client';
import { useActionState } from 'react';
import { signIn } from './actions.js';

export default function LoginForm() {
  const [state, action, pending] = useActionState(signIn, null);
  return (
    <form action={action} style={{ display: 'grid', gap: 10 }}>
      {state?.error && <div className="notice err">{state.error}</div>}
      <label className="f">
        Username
        <input name="username" autoComplete="username" autoCapitalize="none" required autoFocus />
      </label>
      <label className="f">
        Password
        <input type="password" name="password" autoComplete="current-password" required />
      </label>
      <button className="primary" type="submit" disabled={pending}>
        {pending ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}
