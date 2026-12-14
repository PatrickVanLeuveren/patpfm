import { useState } from 'react';
import { api, money, money0 } from './api';
import { euros } from './mortgage';

/** A date with its year: renewals are months ahead. */
const dateYear = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
const signed = (cents: number) => `${cents >= 0 ? '+' : '−'}${money(Math.abs(cents))}`;
const asEuros = (cents?: number | null) => (cents == null ? '' : (cents / 100).toFixed(cents % 100 ? 2 : 0));
const PER_YEAR: Record<string, number> = {
  weekly: 52,
  four_weekly: 13,
  monthly: 12,
  quarterly: 4,
  half_yearly: 2,
  yearly: 1,
};

/** What an insurance can cover, as the form offers it. */
export const COVERS: [string, string][] = [
  ['health', 'Health'],
  ['liability', 'Liability'],
  ['contents', 'Contents'],
  ['home', 'Home (building)'],
  ['car', 'Car'],
  ['travel', 'Travel'],
  ['legal', 'Legal aid'],
  ['life', 'Life'],
  ['funeral', 'Funeral'],
  ['other', 'Something else'],
];
const coverName = (k: string) => COVERS.find(([c]) => c === k)?.[1].toLowerCase() ?? k;
const coverList = (cs: string[]) =>
  cs
    .map(coverName)
    .join(', ')
    .replace(/, ([^,]*)$/, ' and $1');

/**
 * The insurance behind a recurring premium. Bank data shows the premium, not the policy: the app asks
 * whether it is an insurance and what it covers, and shows the premium per year and how it changed, the
 * deductible used this year, the renewal, and next year's premium in the outlook. Whether a cover is
 * needed is not for the app to say.
 */
export function InsurancePanel({ s, reload }: { s: any; reload: () => void }) {
  // Editing: true, or the covers to start with (the term life insurance of a home bought).
  const [editing, setEditing] = useState<boolean | string[]>(false);
  const forget = () => api(`/recurring/${s.id}/product`, { method: 'DELETE' }).then(reload);
  const dismiss = () =>
    api(`/recurring/${s.id}/product`, { method: 'PUT', body: { kind: 'insurance', dismissed: true } }).then(reload);
  if (editing)
    return (
      <InsuranceForm
        s={s}
        covers={Array.isArray(editing) ? editing : undefined}
        onDone={() => {
          setEditing(false);
          reload();
        }}
        onBack={() => setEditing(false)}
      />
    );
  if (s.product?.kind === 'insurance' && s.product.view)
    return <InsuranceCard s={s} onEdit={() => setEditing(true)} onForget={forget} />;
  if (s.dismissed && s.dismissedKind === 'insurance')
    return (
      <p className="muted small" data-insurance="dismissed">
        You said this is not an insurance, so it stays an ordinary recurring payment.{' '}
        <button className="link" onClick={forget}>
          Undo
        </button>
      </p>
    );
  if (s.suggest === 'insurance')
    return (
      <section className="card mortgage-ask" data-insurance="ask">
        <h2>🛡️ Is this an insurance?</h2>
        <p>
          {money(s.amount)} goes to {s.name} {s.cadence === 'monthly' ? 'every month' : 'regularly'}. Say what it
          covers, and the app shows the premium per year and how it changed, what is left of your deductible, when it
          renews, and counts next year's premium in your outlook once your insurer sends it.
        </p>
        {s.lifeFromPlan && (
          <p className="small" data-insurance-from-plan>
            🏡 Is it the term life insurance for your home? You worked out {money0(s.lifeFromPlan.insured)} insured,
            falling with the mortgage over {s.lifeFromPlan.years} years.
          </p>
        )}
        <div className="row">
          {s.lifeFromPlan && (
            <button className="primary" onClick={() => setEditing(['life'])} data-insurance-life>
              Yes, the term life insurance
            </button>
          )}
          <button className={s.lifeFromPlan ? '' : 'primary'} onClick={() => setEditing(true)}>
            {s.lifeFromPlan ? 'Another insurance' : 'Yes, say what it covers'}
          </button>
          <button onClick={dismiss}>It is not</button>
        </div>
      </section>
    );
  return null;
}

function InsuranceCard({ s, onEdit, onForget }: { s: any; onEdit: () => void; onForget: () => void }) {
  const v = s.product.view,
    d = v.deductible,
    health = v.covers.includes('health');
  return (
    <section className="card mortgage" data-insurance="card">
      <div className="card-head">
        <h2>
          Your insurance <span className="muted small">· {coverList(v.covers)}</span>
        </h2>
        <span className="tag">{s.product.example ? 'example figures' : 'from your own figures'}</span>
      </div>
      <table className="facts-table">
        <tbody>
          <tr data-insurance-premium>
            <td>Premium</td>
            <td className="right">
              <b>{money(v.amount)}</b> {s.cadence === 'monthly' ? 'a month' : 'each time'}
              <div className="muted small">{money0(v.perYear)} a year</div>
            </td>
          </tr>
          {v.history.length > 0 && (
            <tr data-insurance-history>
              <td>Changes</td>
              <td className="right">
                {v.history.map((h: any) => (
                  <div key={h.on}>
                    {money(h.before)} → {money(h.after)} on {dateYear(h.on)}{' '}
                    <span className="muted small">
                      ({h.pct >= 0 ? '+' : ''}
                      {h.pct}%)
                    </span>
                  </div>
                ))}
              </td>
            </tr>
          )}
          {v.next && (
            <tr data-insurance-next>
              <td>From {dateYear(v.next.from)}</td>
              <td className="right">
                <b>{money(v.next.amount)}</b>{' '}
                <span className="muted small">
                  · {signed(v.next.change)} a {s.cadence === 'monthly' ? 'month' : 'payment'},{' '}
                  {signed(v.next.perYearChange)} a year
                </span>
                <div className="muted small">counted in your outlook</div>
              </td>
            </tr>
          )}
          {d && (
            <tr data-insurance-deductible>
              <td>Deductible {d.year}</td>
              <td className="right">
                <b>{money(d.used)}</b> of {money0(d.amount)} used
                <div className="deductible-bar" aria-hidden>
                  <i style={{ width: `${Math.min(100, d.amount ? (d.used / d.amount) * 100 : 0)}%` }} />
                </div>
                <div className="muted small">
                  {d.left > 0
                    ? `${money(d.left)} can still be charged this year`
                    : 'all used: no more deductible is charged this year'}
                  {d.bills.length ? ` · ${d.bills.length} bill${d.bills.length === 1 ? '' : 's'} from your bank` : ''}
                </div>
              </td>
            </tr>
          )}
          {v.renewal && (
            <tr data-insurance-renewal>
              <td>Renews</td>
              <td className="right">
                {dateYear(v.renewal.date)}
                {v.renewal.switchUntil && (
                  <div className="muted small">
                    you can switch health insurer until {dateYear(v.renewal.switchUntil)}
                  </div>
                )}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {health && !v.next && (
        <div className="notice" data-insurance-ask-next>
          <p>
            Has your insurer sent next year's premium?{' '}
            <button className="link" onClick={onEdit}>
              Fill it in
            </button>
            , so your outlook counts with it from 1 January.
          </p>
        </div>
      )}
      <p className="muted small">
        What your bank shows and the figures you entered. Not advice: your policy terms decide what is covered.
      </p>
      <div className="row">
        <button onClick={onEdit}>Change</button>
        <button
          className="link"
          onClick={() => confirm('Forget this insurance? It stays an ordinary recurring payment.') && onForget()}
        >
          Not an insurance
        </button>
      </div>
    </section>
  );
}

function InsuranceForm({
  s,
  covers: start,
  onDone,
  onBack,
}: {
  s: any;
  covers?: string[];
  onDone: () => void;
  onBack: () => void;
}) {
  const f = s.product?.kind === 'insurance' ? s.product.facts : null,
    ex = s.exampleInsurance;
  const [covers, setCovers] = useState<string[]>(
    f?.covers ?? start ?? (ex?.covers?.[0] !== 'other' ? (ex?.covers ?? []) : []),
  );
  const [renews, setRenews] = useState(f?.renewsOn ?? '');
  const [deductible, setDeductible] = useState(asEuros(f?.deductible));
  const [premium, setPremium] = useState(asEuros(f?.newPremium));
  const [from, setFrom] = useState(f?.newFrom ?? ex?.newFrom ?? '');
  const [example, setExample] = useState(false);
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const health = covers.includes('health');
  const mine = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    set(e.target.value);
    setExample(false);
    setError(null);
  };
  const toggle = (k: string) => {
    setCovers(covers.includes(k) ? covers.filter((c) => c !== k) : [...covers, k]);
    setExample(false);
    setError(null);
  };
  const fill = () => {
    setCovers(ex.covers);
    setRenews(ex.renewsOn ?? '');
    setDeductible(asEuros(ex.deductible));
    setPremium(asEuros(ex.newPremium));
    setFrom(ex.newFrom ?? '');
    setExample(true);
    setError(null);
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const facts = {
      covers,
      renewsOn: health ? null : renews || null,
      deductible: deductible.trim() ? euros(deductible) : null,
      newPremium: premium.trim() ? euros(premium) : null,
      newFrom: premium.trim() ? from : null,
    };
    api(`/recurring/${s.id}/product`, { method: 'PUT', body: { kind: 'insurance', facts, example } })
      .then(onDone)
      .catch((x) => setError({ text: x.message, field: x.field }));
  };
  const bad = (k: string) => (error?.field === k ? 'bad' : '');
  return (
    <form className="card mortgage-form" data-insurance="form" onSubmit={save}>
      <h2>What does it cover?</h2>
      <p className="muted">Your policy or the insurer's app has it. Only you see this; the rest is optional.</p>
      <fieldset className={`insurance-covers ${bad('covers')}`} data-insurance-covers>
        <legend>Covers</legend>
        {COVERS.map(([k, name]) => (
          <label key={k}>
            <input type="checkbox" checked={covers.includes(k)} onChange={() => toggle(k)} data-cover={k} /> {name}
          </label>
        ))}
      </fieldset>
      <div className="mortgage-fields">
        {health ? (
          <p className="muted small">Health insurance renews on 1 January; you can switch insurer until 31 December.</p>
        ) : (
          <label>
            Renews on <span className="muted small">(optional)</span>
            <input className={bad('renewsOn')} type="date" value={renews} onChange={mine(setRenews)} />
          </label>
        )}
        <label>
          Deductible a year <span className="muted small">(optional)</span>
          <input
            className={bad('deductible')}
            inputMode="decimal"
            placeholder={health ? '€ 385 compulsory in 2026' : '€ 0'}
            value={deductible}
            onChange={mine(setDeductible)}
          />
        </label>
        <label>
          New premium <span className="muted small">(optional)</span>
          <input
            className={bad('newPremium')}
            inputMode="decimal"
            placeholder={`from your insurer's letter, now ${money(s.amount)}`}
            value={premium}
            onChange={mine(setPremium)}
          />
        </label>
        {premium.trim() && (
          <label>
            From
            <input className={bad('newFrom')} type="date" value={from} onChange={mine(setFrom)} required />
          </label>
        )}
      </div>
      {ex && (
        <p className="muted small">
          Nothing at hand?{' '}
          <button type="button" className="link" data-insurance-example onClick={fill}>
            Fill in example figures
          </button>{' '}
          that fit this payment.
        </p>
      )}
      {error && <p className="error">{error.text}</p>}
      <div className="row">
        <button className="primary" disabled={!covers.length}>
          Save
        </button>
        <button type="button" onClick={onBack}>
          Back
        </button>
      </div>
    </form>
  );
}

/** All insurance premiums together on Recurring: what you pay for insurance a month and a year. */
export function InsuranceSummary({ rows }: { rows: any[] }) {
  const list = rows.filter((s) => s.insurance && s.status === 'active' && s.direction === 'out');
  if (!list.length) return null;
  const year = (s: any) => Math.round(Number(s.amount) * (PER_YEAR[s.cadence] ?? 12));
  const total = list.reduce((x, s) => x + year(s), 0);
  return (
    <section className="card" data-insurance-summary>
      <div className="row between">
        <h2>🛡️ Insurance</h2>
        <span>
          <b>{money0(total / 12)}</b> <span className="muted">a month · {money0(total)} a year</span>
        </span>
      </div>
      <p className="muted">
        The premiums found in your payments, {list.length} in all. Open one to say what it covers.
      </p>
      <table className="cards plain">
        <tbody>
          {list.map((s) => (
            <tr key={s.id}>
              <td>
                <span className="ava inline">{s.icon}</span>
                <a className="plain" href={`#recurring/${s.id}`}>
                  <b>{s.name}</b>
                </a>
                {s.product !== 'insurance' && <span className="tag">not told yet</span>}
                <div className="muted small">{s.category}</div>
              </td>
              <td className="right nowrap">
                {money(Number(s.amount))}
                <div className="muted small">{money0(year(s))} a year</div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
