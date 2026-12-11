import { useState } from 'react';
import { api, money } from './api';

/**
 * An amount from the preferences, changed where it is shown: the amount with a pencil, and on
 * click a field to type the new one. Saved as a preference, so it is kept in the list of changes.
 */
export function InlineMoney({ prefKey, label, value, sign = '', onSaved }: { prefKey: string; label: string; value: number; sign?: string; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const open = () => { setText(value ? (value / 100).toFixed(2).replace(/\.00$/, '') : ''); setError(''); setEditing(true); };
  const save = () => {
    const v = Math.round(Number((text.trim() || '0').replace(',', '.')) * 100);
    if (Number.isNaN(v)) return setError('Type an amount, for example 250');
    if (v === value) return setEditing(false);
    setBusy(true);
    api('/preferences', { method: 'PATCH', body: { [prefKey]: v } }).then(() => { setEditing(false); onSaved(); }).catch((e) => setError(e.message)).finally(() => setBusy(false));
  };
  if (!editing) return (
    <span className="inline-pref" data-inline-pref={prefKey}>
      {value ? <>{sign}{money(value)}</> : <span className="inline-none">not set</span>}
      <button className="inline-edit" onClick={open} aria-label={`Change ${label.toLowerCase()}${value ? `, now ${money(value)}` : ', not set'}`} title={`Change your ${label.toLowerCase()}`}>{value ? '✎' : 'Set one'}</button>
    </span>
  );
  return (
    <form className="inline-pref editing" data-inline-pref={prefKey} onSubmit={(e) => { e.preventDefault(); save(); }}>
      <span className="inline-field"><span aria-hidden="true">€</span>
        <input autoFocus aria-label={`${label} in euros`} inputMode="decimal" value={text} disabled={busy} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setEditing(false)} /></span>
      <button className="inline-save" disabled={busy}>{busy ? '…' : 'Save'}</button>
      <button type="button" className="inline-cancel" onClick={() => setEditing(false)} aria-label="Cancel">×</button>
      {error && <span className="inline-error" role="alert">{error}</span>}
    </form>
  );
}
