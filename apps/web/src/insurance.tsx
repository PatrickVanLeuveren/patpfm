import { useState } from 'react';
import { api, money, money0 } from './api';
import { euros } from './mortgage';
import { locale, plural, rich, t } from './i18n';

/** A date with its year: renewals are months ahead. */
const dateYear = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString(locale, {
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
  ['health', t('Health')],
  ['liability', t('Liability')],
  ['contents', t('Contents')],
  ['home', t('Home (building)')],
  ['car', t('Car')],
  ['travel', t('Travel')],
  ['legal', t('Legal aid')],
  ['life', t('Life')],
  ['funeral', t('Funeral')],
  ['other', t('Something else')],
];
const coverName = (k: string) => COVERS.find(([c]) => c === k)?.[1].toLowerCase() ?? k;
const coverList = (cs: string[]) => {
  const names = cs.map(coverName);
  return names.length > 1
    ? t('{list} and {last}', { list: names.slice(0, -1).join(', '), last: names.at(-1) ?? '' })
    : (names[0] ?? '');
};
/** "€ 12 goes to Insurer every month", the start of the question about a payment. */
const goesTo = (s: { amount: number; name: string; cadence: string }) =>
  s.cadence === 'monthly'
    ? t('{amount} goes to {name} every month', { amount: money(s.amount), name: s.name })
    : t('{amount} goes to {name} regularly', { amount: money(s.amount), name: s.name });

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
        {t('You said this is not an insurance, so it stays an ordinary recurring payment.')}{' '}
        <button className="link" onClick={forget}>
          {t('Undo')}
        </button>
      </p>
    );
  if (s.suggest === 'insurance')
    return (
      <section className="card mortgage-ask" data-insurance="ask">
        <h2>{t('🛡️ Is this an insurance?')}</h2>
        <p>
          {goesTo(s)}.{' '}
          {t(
            "Say what it covers, and the app shows the premium per year and how it changed, what is left of your deductible, when it renews, and counts next year's premium in your outlook once your insurer sends it.",
          )}
        </p>
        {s.lifeFromPlan && (
          <p className="small" data-insurance-from-plan>
            {t(
              '🏡 Is it the term life insurance for your home? You worked out {amount} insured, falling with the mortgage over {years} years.',
              { amount: money0(s.lifeFromPlan.insured), years: s.lifeFromPlan.years },
            )}
          </p>
        )}
        <div className="row">
          {s.lifeFromPlan && (
            <button className="primary" onClick={() => setEditing(['life'])} data-insurance-life>
              {t('Yes, the term life insurance')}
            </button>
          )}
          <button className={s.lifeFromPlan ? '' : 'primary'} onClick={() => setEditing(true)}>
            {s.lifeFromPlan ? t('Another insurance') : t('Yes, say what it covers')}
          </button>
          <button onClick={dismiss}>{t('It is not')}</button>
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
          {t('Your insurance')} <span className="muted small">· {coverList(v.covers)}</span>
        </h2>
        <span className="tag">{s.product.example ? t('example figures') : t('from your own figures')}</span>
      </div>
      <table className="facts-table">
        <tbody>
          <tr data-insurance-premium>
            <td>{t('Premium')}</td>
            <td className="right">
              {s.cadence === 'monthly'
                ? rich('<b>{amount}</b> a month', { b: (text) => <b>{text}</b>, amount: money(v.amount) })
                : rich('<b>{amount}</b> each time', { b: (text) => <b>{text}</b>, amount: money(v.amount) })}
              <div className="muted small">{t('{amount} a year', { amount: money0(v.perYear) })}</div>
            </td>
          </tr>
          {v.history.length > 0 && (
            <tr data-insurance-history>
              <td>{t('Changes')}</td>
              <td className="right">
                {v.history.map((h: any) => (
                  <div key={h.on}>
                    {t('{before} → {after} on {date}', {
                      before: money(h.before),
                      after: money(h.after),
                      date: dateYear(h.on),
                    })}{' '}
                    <span className="muted small">
                      ({h.pct >= 0 ? '+' : ''}
                      {Number(h.pct).toLocaleString(locale)}%)
                    </span>
                  </div>
                ))}
              </td>
            </tr>
          )}
          {v.next && (
            <tr data-insurance-next>
              <td>{t('From {date}', { date: dateYear(v.next.from) })}</td>
              <td className="right">
                <b>{money(v.next.amount)}</b>{' '}
                <span className="muted small">
                  {s.cadence === 'monthly'
                    ? t('· {change} a month, {yearChange} a year', {
                        change: signed(v.next.change),
                        yearChange: signed(v.next.perYearChange),
                      })
                    : t('· {change} a payment, {yearChange} a year', {
                        change: signed(v.next.change),
                        yearChange: signed(v.next.perYearChange),
                      })}
                </span>
                <div className="muted small">{t('counted in your outlook')}</div>
              </td>
            </tr>
          )}
          {d && (
            <tr data-insurance-deductible>
              <td>{t('Deductible {year}', { year: d.year })}</td>
              <td className="right">
                {rich('<b>{used}</b> of {amount} used', {
                  b: (text) => <b>{text}</b>,
                  used: money(d.used),
                  amount: money0(d.amount),
                })}
                <div className="deductible-bar" aria-hidden>
                  <i style={{ width: `${Math.min(100, d.amount ? (d.used / d.amount) * 100 : 0)}%` }} />
                </div>
                <div className="muted small">
                  {[
                    d.left > 0
                      ? t('{amount} can still be charged this year', { amount: money(d.left) })
                      : t('all used: no more deductible is charged this year'),
                    d.bills.length ? plural(d.bills.length, '{n} bill from your bank', '{n} bills from your bank') : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </td>
            </tr>
          )}
          {v.renewal && (
            <tr data-insurance-renewal>
              <td>{t('Renews')}</td>
              <td className="right">
                {dateYear(v.renewal.date)}
                {v.renewal.switchUntil && (
                  <div className="muted small">
                    {t('you can switch health insurer until {date}', { date: dateYear(v.renewal.switchUntil) })}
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
            {rich(
              "Has your insurer sent next year's premium? <a>Fill it in</a>, so your outlook counts with it from 1 January.",
              {
                a: (text) => (
                  <button className="link" onClick={onEdit}>
                    {text}
                  </button>
                ),
              },
            )}
          </p>
        </div>
      )}
      <p className="muted small">
        {t('What your bank shows and the figures you entered. Not advice: your policy terms decide what is covered.')}
      </p>
      <div className="row">
        <button onClick={onEdit}>{t('Change')}</button>
        <button
          className="link"
          onClick={() => confirm(t('Forget this insurance? It stays an ordinary recurring payment.')) && onForget()}
        >
          {t('Not an insurance')}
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
      <h2>{t('What does it cover?')}</h2>
      <p className="muted">
        {t("Your policy or the insurer's app has it. Only you see this; the rest is optional.")}
      </p>
      <fieldset className={`insurance-covers ${bad('covers')}`} data-insurance-covers>
        <legend>{t('Covers')}</legend>
        {COVERS.map(([k, name]) => (
          <label key={k}>
            <input type="checkbox" checked={covers.includes(k)} onChange={() => toggle(k)} data-cover={k} /> {name}
          </label>
        ))}
      </fieldset>
      <div className="mortgage-fields">
        {health ? (
          <p className="muted small">
            {t('Health insurance renews on 1 January; you can switch insurer until 31 December.')}
          </p>
        ) : (
          <label>
            {t('Renews on')} <span className="muted small">{t('(optional)')}</span>
            <input className={bad('renewsOn')} type="date" value={renews} onChange={mine(setRenews)} />
          </label>
        )}
        <label>
          {t('Deductible a year')} <span className="muted small">{t('(optional)')}</span>
          <input
            className={bad('deductible')}
            inputMode="decimal"
            placeholder={health ? t('€ 385 compulsory in 2026') : '€ 0'}
            value={deductible}
            onChange={mine(setDeductible)}
          />
        </label>
        <label>
          {t('New premium')} <span className="muted small">{t('(optional)')}</span>
          <input
            className={bad('newPremium')}
            inputMode="decimal"
            placeholder={t("from your insurer's letter, now {amount}", { amount: money(s.amount) })}
            value={premium}
            onChange={mine(setPremium)}
          />
        </label>
        {premium.trim() && (
          <label>
            {t('From')}
            <input className={bad('newFrom')} type="date" value={from} onChange={mine(setFrom)} required />
          </label>
        )}
      </div>
      {ex && (
        <p className="muted small">
          {rich('Nothing at hand? <a>Fill in example figures</a> that fit this payment.', {
            a: (text) => (
              <button type="button" className="link" data-insurance-example onClick={fill}>
                {text}
              </button>
            ),
          })}
        </p>
      )}
      {error && <p className="error">{error.text}</p>}
      <div className="row">
        <button className="primary" disabled={!covers.length}>
          {t('Save')}
        </button>
        <button type="button" onClick={onBack}>
          {t('Back')}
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
        <h2>{t('🛡️ Insurance')}</h2>
        <span>
          <b>{money0(total / 12)}</b>{' '}
          <span className="muted">{t('a month · {amount} a year', { amount: money0(total) })}</span>
        </span>
      </div>
      <p className="muted">
        {t('The premiums found in your payments, {n} in all. Open one to say what it covers.', { n: list.length })}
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
                {s.product !== 'insurance' && <span className="tag">{t('not told yet')}</span>}
                <div className="muted small">{s.category}</div>
              </td>
              <td className="right nowrap">
                {money(Number(s.amount))}
                <div className="muted small">{t('{amount} a year', { amount: money0(year(s)) })}</div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
