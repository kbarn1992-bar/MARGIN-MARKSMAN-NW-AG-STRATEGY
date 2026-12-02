'use client';
import { useState, useTransition } from 'react';

export default function TestButton({ action, label = 'Test connection' }) {
  const [result, setResult] = useState(null);
  const [pending, start] = useTransition();
  return (
    <div className="row" style={{ alignItems: 'center' }}>
      <button type="button" disabled={pending} onClick={() => start(async () => setResult(await action()))}>
        {pending ? 'Testing…' : label}
      </button>
      {result && <span className={`pill ${result.ok ? 'ok' : 'bad'}`}>{result.detail}</span>}
    </div>
  );
}
