import { useState } from 'react';
import type { ExamplePerson } from '@patpfm/api-contract';
import { api } from './api';
import { useData } from './usedata';
import { householdPhoto } from './art';
import { Measures } from './widgets';
import { Accounts } from './accounts';
import { CoverSettings } from './cover';
import { MODES, THEMES, changeLook, useLook } from './look';

const when = (s: string) =>
  new Date(s).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** One preference: the control that fits its kind. Saves when the value is complete. */
function Field({ f, save, rev }: { f: any; save: (v: unknown) => void; rev: number }) {
  if (f.kind === 'boolean')
    return (
      <button
        className={`switch ${f.value ? 'on' : ''}`}
        role="switch"
        aria-checked={f.value}
        aria-label={f.label}
        onClick={() => save(!f.value)}
      >
        <i />
      </button>
    );
  if (f.kind === 'choice')
    return (
      <select aria-label={f.label} value={f.value ?? ''} onChange={(e) => save(e.target.value)}>
        {Object.entries(f.options).map(([k, v]) => (
          <option key={k} value={k}>
            {v as string}
          </option>
        ))}
      </select>
    );
  const money = f.kind === 'money',
    rate = f.kind === 'rate';
  // A rate may have decimals and may be left empty.
  const parse = (s: string) =>
    money
      ? Math.round(Number(s.replace(',', '.')) * 100)
      : rate
        ? s.trim()
          ? Math.round(Number(s.replace(',', '.')) * 100) / 100
          : null
        : Number(s);
  return (
    <span className="unit-input">
      {money && <span>€</span>}
      <input
        key={`${f.value}:${rev}`}
        aria-label={f.label}
        inputMode={money || rate ? 'decimal' : 'numeric'}
        defaultValue={money ? (f.value / 100).toFixed(2) : (f.value ?? '')}
        placeholder={rate ? 'not set' : undefined}
        onBlur={(e) => {
          const v = parse(e.target.value);
          if (!(typeof v === 'number' && Number.isNaN(v)) && v !== f.value) save(v);
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      {(f.kind === 'percentage' || rate) && <span>%</span>}
      {f.kind === 'number' && f.unit && <span>{f.unit}</span>}
    </span>
  );
}

/** The colour theme, and light or dark. Applied at once; kept with the user. */
function LookCard() {
  const { look } = useLook();
  const [error, setError] = useState('');
  const change = (c: Parameters<typeof changeLook>[0]) =>
    changeLook(c)
      .then(() => setError(''))
      .catch((e) => setError(`Shown here, but not saved: ${e.message}`));
  return (
    <section className="card" data-look>
      <h2>Look</h2>
      <p className="muted small">
        Choose the colours you like. They are kept with your account, so the app looks the same on your other devices.
      </p>
      <div className="themes" role="radiogroup" aria-label="Colour theme">
        {THEMES.map((t) => (
          <button
            key={t.key}
            role="radio"
            aria-checked={look.theme === t.key}
            className={`theme ${look.theme === t.key ? 'on' : ''}`}
            data-theme-key={t.key}
            onClick={() => change({ theme: t.key })}
          >
            <span
              className="theme-sample"
              style={{ background: `linear-gradient(135deg, ${t.sample[0]}, ${t.sample[1]})` }}
              aria-hidden="true"
            >
              <i />
              <i />
            </span>
            <b>
              {t.name}
              {look.theme === t.key && (
                <span className="theme-check" aria-hidden="true">
                  {' '}
                  ✓
                </span>
              )}
            </b>
            <span className="muted small">{t.hint}</span>
          </button>
        ))}
      </div>
      <div className="row between pref">
        <div>
          <b>Light or dark</b>
          <div className="muted small">The ☀️ / 🌙 button at the top switches between light and dark as well.</div>
        </div>
        <div className="seg" role="radiogroup" aria-label="Light or dark">
          {MODES.map(([k, name]) => (
            <button
              key={k}
              role="radio"
              aria-checked={look.mode === k}
              className={look.mode === k ? 'on' : ''}
              onClick={() => change({ mode: k })}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/** Start again with the made-up data of an example household, or with nothing. */
function StartAgain() {
  const protos = useData<ExamplePerson[]>('/prototypes').data ?? [];
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const chosen = protos.find((p) => p.key === key);
  const run = (prototype: string | null, question: string) => {
    if (!confirm(question)) return;
    setBusy(true);
    setError('');
    api('/data/reset', { method: 'POST', body: { prototype } })
      .then(() => location.reload())
      .catch((e) => {
        setError(e.message);
        setBusy(false);
      });
  };
  return (
    <section className="card" data-start-again>
      <h2>Start again</h2>
      <p className="muted small">
        Replace what is in the app by the made-up data of an example household, or remove your transactions. The people
        in the photos are made up too. Your preferences, rules, calculations and sign-in stay.
      </p>
      <div className="households" role="radiogroup" aria-label="Example household">
        {protos.map((p) => {
          const photo = householdPhoto(p.key);
          return (
            <button
              key={p.key}
              type="button"
              role="radio"
              aria-checked={p.key === key}
              className={`household ${p.key === key ? 'on' : ''}`}
              data-household={p.key}
              disabled={busy}
              onClick={() => setKey(p.key === key ? '' : p.key)}
            >
              {photo && <img src={photo} alt="" width={512} height={512} loading="lazy" decoding="async" />}
              <b>{p.name}</b>
              <span>
                {p.age} · {p.home}
              </span>
            </button>
          );
        })}
      </div>
      {chosen && (
        <p className="small" data-household-summary>
          <b>{chosen.home}.</b> {chosen.summary}
        </p>
      )}
      <div className="row form-row">
        <button
          className="primary"
          disabled={!chosen || busy}
          onClick={() =>
            chosen &&
            run(
              key,
              `Replace your accounts, transactions, goals and budgets by the example "${chosen.name}"? This cannot be undone.`,
            )
          }
        >
          {busy ? 'Working…' : chosen ? `Load “${chosen.name}”` : 'Choose an example above'}
        </button>
        <button
          disabled={busy}
          onClick={() =>
            run(
              null,
              'Remove all your transactions and what was worked out from them? Your accounts, goals and budgets stay. This cannot be undone.',
            )
          }
        >
          Empty my transactions
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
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
  const save = (key: string, value: unknown) =>
    api('/preferences', { method: 'PATCH', body: { [key]: value } })
      .then(() => {
        setError('');
        reload();
      })
      .catch((e) => {
        setError(e.message);
        setRev((n) => n + 1);
      });
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Preferences</h1>
          <p className="muted">
            How the app should look at your money. Calculations can use these values, and every change is kept below.
          </p>
        </div>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <Measures screen="preferences" onChange={reload} />
      {groups.map((g) => (
        <section className="card" key={g} id={`preferences-${g.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>
          <h2>{g}</h2>
          {visible
            .filter((f: any) => f.group === g)
            .map((f: any) => (
              <div className="row between pref" key={f.key}>
                <div>
                  <b>{f.label}</b>
                  <div className="muted small">{f.hint}</div>
                </div>
                <Field f={f} rev={rev} save={(v) => save(f.key, v)} />
              </div>
            ))}
        </section>
      ))}
      <CoverSettings />
      <LookCard />
      <Accounts />
      <StartAgain />
      <section className="card">
        <h2>Changes</h2>
        {!data.history.length ? (
          <p className="muted">
            Nothing changed yet. Changes you make here show up in this list, and a nudge rule on "You change a
            preference" can react to them.
          </p>
        ) : (
          <table>
            <tbody>
              {data.history.map((h: any, i: number) => (
                <tr key={i}>
                  <td className="muted nowrap">{when(h.at)}</td>
                  <td>
                    <b>{h.label}</b>
                  </td>
                  <td>
                    <span className="muted">{h.from} → </span>
                    {h.to}
                  </td>
                  <td className="muted small right">{h.by === 'you' ? '' : `by ${h.by}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
