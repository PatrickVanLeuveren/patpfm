import { useState } from 'react';
import { api } from './api';
import { useData } from './main';
import { Measures } from './widgets';
import { Accounts } from './admin';

const when = (s: string) => new Date(s).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** One preference: the control that fits its kind. Saves when the value is complete. */
function Field({ f, save, rev }: { f: any; save: (v: unknown) => void; rev: number }) {
  if (f.kind === 'boolean') return <button className={`switch ${f.value ? 'on' : ''}`} role="switch" aria-checked={f.value} aria-label={f.label} onClick={() => save(!f.value)}><i /></button>;
  if (f.kind === 'choice') return <select aria-label={f.label} value={f.value ?? ''} onChange={(e) => save(e.target.value)}>{Object.entries(f.options).map(([k, v]) => <option key={k} value={k}>{v as string}</option>)}</select>;
  const money = f.kind === 'money';
  const parse = (s: string) => (money ? Math.round(Number(s.replace(',', '.')) * 100) : Number(s));
  return (
    <span className="unit-input">{money && <span>€</span>}
      <input key={`${f.value}:${rev}`} aria-label={f.label} inputMode={money ? 'decimal' : 'numeric'} defaultValue={money ? (f.value / 100).toFixed(2) : f.value}
        onBlur={(e) => { const v = parse(e.target.value); if (!Number.isNaN(v) && v !== f.value) save(v); }} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
      {f.kind === 'percentage' && <span>%</span>}{f.kind === 'number' && f.unit && <span>{f.unit}</span>}</span>
  );
}

export function Preferences() {
  const { data, reload } = useData<any>('/preferences');
  const [error, setError] = useState('');
  const [rev, setRev] = useState(0); // a refused value is put back
  if (!data) return <p className="muted">Loading…</p>;
  const values = Object.fromEntries(data.fields.map((f: any) => [f.key, f.value]));
  const visible = data.fields.filter((f: any) => !f.when || f.when.in.includes(values[f.when.key]));
  const groups = [...new Set(visible.map((f: any) => f.group))] as string[];
  const save = (key: string, value: unknown) => api('/preferences', { method: 'PATCH', body: { [key]: value } }).then(() => { setError(''); reload(); }).catch((e) => { setError(e.message); setRev((n) => n + 1); });
  return (
    <>
      <div className="page-head"><div><h1>Preferences</h1><p className="muted">How the app should look at your money. Calculations can use these values, and every change is kept below.</p></div></div>
      {error && <p className="error" role="alert">{error}</p>}
      <Measures screen="preferences" onChange={reload} />
      {groups.map((g) => (
        <section className="card" key={g}>
          <h2>{g}</h2>
          {visible.filter((f: any) => f.group === g).map((f: any) => (
            <div className="row between pref" key={f.key}>
              <div><b>{f.label}</b><div className="muted small">{f.hint}</div></div>
              <Field f={f} rev={rev} save={(v) => save(f.key, v)} />
            </div>
          ))}
        </section>
      ))}
      <Accounts />
      <section className="card">
        <h2>Changes</h2>
        {!data.history.length ? <p className="muted">Nothing changed yet. Changes you make here show up in this list, and a nudge rule on "You change a preference" can react to them.</p> : (
          <table><tbody>{data.history.map((h: any, i: number) => (
            <tr key={i}><td className="muted nowrap">{when(h.at)}</td><td><b>{h.label}</b></td><td><span className="muted">{h.from} → </span>{h.to}</td><td className="muted small right">{h.by === 'you' ? '' : `by ${h.by}`}</td></tr>
          ))}</tbody></table>
        )}
      </section>
    </>
  );
}
