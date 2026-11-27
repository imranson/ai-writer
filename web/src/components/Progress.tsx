import { useEffect, useState } from 'react';
import { Spinner } from './ui';

export interface StageEntry {
  stage: string;
  message: string;
  at: number;
}

export function Progress({ entries, startedAt, onCancel }: { entries: StageEntry[]; startedAt: number; onCancel: () => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const secs = Math.floor((now - startedAt) / 1000);
  const last = entries[entries.length - 1];
  return (
    <div className="progress" role="status" aria-live="polite">
      <div className="progress-head">
        <Spinner />
        <strong>{last?.message ?? 'Starting…'}</strong>
        <span className="muted">
          {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
        </span>
        <button className="small" onClick={onCancel}>
          Cancel
        </button>
      </div>
      {entries.length > 1 && (
        <ol className="progress-steps">
          {entries.slice(0, -1).map((e, i) => (
            <li key={i}>
              <span className="tick">✓</span> {e.message}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
