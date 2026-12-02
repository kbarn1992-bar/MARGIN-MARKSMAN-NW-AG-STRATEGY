'use client';
import { useState } from 'react';

export default function CopyButton({ text, label = 'Copy link' }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() =>
        navigator.clipboard
          .writeText(text)
          .then(() => {
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          })
          .catch(() => {})
      }
    >
      {done ? 'Copied' : label}
    </button>
  );
}
