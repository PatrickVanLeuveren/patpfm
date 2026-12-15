import { useState } from 'react';
import { api, money0, todayIs } from './api';
import { euros } from './mortgage';
import { locale, plural, rich, t } from './i18n';

/** A date with its year: values are read months apart. */
const dateYear = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
const signed0 = (cents: number) => `${cents >= 0 ? '+' : '−'}${money0(Math.abs(cents))}`;

/**
 * The investment plan behind a recurring payment. The bank shows what goes to the provider, not what it
 * is worth: the app adds up the deposits, and the value is the figure the user reads in the provider's app.
 * It shows the numbers as they are and gives no advice on what to invest in.
 */
export function InvestmentPanel({ s, reload }: { s: any; reload: () => void }) {
  const [editing, setEditing] = useState(false);
  const forget = () => api(`/recurring/${s.id}/product`, { method: 'DELETE' }).then(reload);
  const put = (body: object) =>
    api(`/recurring/${s.id}/product`, { method: 'PUT', body: { kind: 'investment', ...body } }).then(reload);
  if (editing)
    return (
      <ValueForm
        s={s}
        onDone={() => {
          setEditing(false);
          reload();
        }}
        onBack={() => setEditing(false)}
      />
    );
  if (s.product?.kind === 'investment' && s.product.view)
    return <InvestmentCard s={s} onEdit={() => setEditing(true)} onForget={forget} />;
  if (s.dismissed && s.dismissedKind === 'investment')
    return (
      <p className="muted small" data-investment="dismissed">
        {t('You said this is not an investment plan, so it stays an ordinary recurring payment.')}{' '}
        <button className="link" onClick={forget}>
          {t('Undo')}
        </button>
      </p>
    );
  if (s.suggest === 'investment') {
    const v = s.investment;
    const monthly = s.cadence === 'monthly';
    const start = s.amount
      ? monthly
        ? t('{amount} goes to {name} every month', { amount: money0(s.amount), name: s.name })
        : t('{amount} goes to {name} regularly', { amount: money0(s.amount), name: s.name })
      : monthly
        ? t('Money goes to {name} every month', { name: s.name })
        : t('Money goes to {name} regularly', { name: s.name });
    const sum = { start, putIn: money0(v?.putIn ?? 0), date: v?.firstOn ? dateYear(v.firstOn) : '' };
    return (
      <section className="card mortgage-ask" data-investment="ask">
        <h2>{t('📈 Is this an investment plan?')}</h2>
        <p>
          {!v?.deposits
            ? `${start}.`
            : v.firstOn
              ? plural(
                  v.deposits,
                  '{start}: {putIn} in {n} deposit since {date}.',
                  '{start}: {putIn} in {n} deposits since {date}.',
                  sum,
                )
              : plural(v.deposits, '{start}: {putIn} in {n} deposit.', '{start}: {putIn} in {n} deposits.', sum)}{' '}
          {t(
            "If it is, the app keeps count of what you put in, and next to it what it is worth when you fill that in from your provider's app.",
          )}
        </p>
        <div className="row">
          <button className="primary" data-investment-yes onClick={() => put({ facts: {} })}>
            {t('Yes, keep count')}
          </button>
          <button onClick={() => put({ dismissed: true })}>{t('It is not')}</button>
        </div>
      </section>
    );
  }
  return null;
}

function InvestmentCard({ s, onEdit, onForget }: { s: any; onEdit: () => void; onForget: () => void }) {
  const v = s.product.view,
    history: { on: string; value: number }[] = s.product.facts?.history ?? [];
  const pct = v.difference != null && v.netAtValue > 0 ? Math.round((v.difference / v.netAtValue) * 1000) / 10 : null;
  return (
    <section className="card mortgage" data-investment="card">
      <div className="card-head">
        <h2>
          {t('Your investment plan')} <span className="muted small">· {s.name}</span>
        </h2>
        <span>
          <a className="small all-parts" href="#investments">
            {t('Funds and value ›')}
          </a>
          <span className="tag">
            {v.value == null
              ? t('deposits from your bank')
              : s.product.example
                ? t('example figures')
                : t('value from your own figure')}
          </span>
        </span>
      </div>
      <table className="facts-table">
        <tbody>
          <tr data-investment-put-in>
            <td>{t('Put in so far')}</td>
            <td className="right">
              <b>{money0(v.putIn - v.takenOut)}</b>
              <div className="muted small">
                {[
                  v.firstOn
                    ? plural(v.deposits, '{n} deposit since {date}', '{n} deposits since {date}', {
                        date: dateYear(v.firstOn),
                      })
                    : plural(v.deposits, '{n} deposit', '{n} deposits'),
                  v.takenOut > 0 ? t('{amount} came back', { amount: money0(v.takenOut) }) : '',
                  t('from your bank'),
                ]
                  .filter(Boolean)
                  .join(', ')}
              </div>
            </td>
          </tr>
          {v.value != null ? (
            <>
              <tr data-investment-value>
                <td>{t('Worth')}</td>
                <td className="right">
                  <b>{money0(v.value)}</b>
                  <div className="muted small">
                    {t('on {date}, by your own figure', { date: dateYear(v.valueOn) })}
                  </div>
                </td>
              </tr>
              <tr data-investment-difference>
                <td>{t('Difference')}</td>
                <td className="right">
                  <b>{signed0(v.difference)}</b>
                  {pct != null && (
                    <span className="muted small">
                      {' '}
                      ({pct >= 0 ? '+' : ''}
                      {pct.toLocaleString(locale)}%)
                    </span>
                  )}
                  <div className="muted small">
                    {t('against {amount} put in up to that day', { amount: money0(v.netAtValue) })}
                  </div>
                </td>
              </tr>
              {v.sinceValue !== 0 && (
                <tr>
                  <td>{t('Since then')}</td>
                  <td className="right">
                    {t('{amount} put in', { amount: money0(v.sinceValue) })}
                    <div className="muted small">{t('not in that value yet')}</div>
                  </td>
                </tr>
              )}
            </>
          ) : (
            <tr data-investment-value>
              <td>{t('Worth')}</td>
              <td className="right">
                <span className="muted">{t('not filled in')}</span>{' '}
                <button className="link" onClick={onEdit}>
                  {t('Fill it in')}
                </button>
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {v.stale && (
        <div className="notice" data-investment-stale>
          <p>
            {t(
              "Your figure is from {date}, more than three months ago. Look up what it is worth today in your provider's app and fill it in.",
              { date: dateYear(v.valueOn) },
            )}
          </p>
        </div>
      )}
      {history.length > 0 && (
        <details className="investment-history">
          <summary className="muted small">{t('Earlier values ({n})', { n: history.length })}</summary>
          <table>
            <tbody>
              {history.map((h) => (
                <tr key={h.on}>
                  <td>{dateYear(h.on)}</td>
                  <td className="right num">{money0(h.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      <p className="muted small">
        {t(
          'The bank shows what you put in, not what it is worth: the value is the figure you enter. These are your own numbers, not advice. Investing carries risk: the value can go down as well as up.',
        )}
      </p>
      <div className="row">
        <button onClick={onEdit}>{v.value == null ? t('Fill in the value') : t('Update the value')}</button>
        <button
          className="link"
          onClick={() => confirm(t('Forget this investment plan? It stays an ordinary recurring payment.')) && onForget()}
        >
          {t('Not an investment plan')}
        </button>
      </div>
    </section>
  );
}

function ValueForm({ s, onDone, onBack }: { s: any; onDone: () => void; onBack: () => void }) {
  const f = s.product?.facts ?? {};
  const [value, setValue] = useState(f.value != null ? String(Math.round(f.value / 100)) : '');
  const [on, setOn] = useState(todayIs());
  const [example, setExample] = useState(false);
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const fill = () => {
    const e = s.exampleInvestment;
    setValue(String(Math.round(e.value / 100)));
    setOn(e.valueOn);
    setExample(true);
    setError(null);
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    api(`/recurring/${s.id}/product`, {
      method: 'PUT',
      body: { kind: 'investment', facts: { value: euros(value), valueOn: on }, example },
    })
      .then(onDone)
      .catch((x) => setError({ text: x.message, field: x.field }));
  };
  const bad = (k: string) => (error?.field === k ? 'bad' : '');
  return (
    <form className="card mortgage-form" data-investment="form" onSubmit={save}>
      <h2>{t('What is it worth?')}</h2>
      <p className="muted">
        {t(
          "Your provider's app or yearly statement shows it. Fill in the value and the day you read it; the earlier value is kept, so you see how it went.",
        )}
      </p>
      <div className="mortgage-fields">
        <label>
          {t('Value')}
          <input
            className={bad('value')}
            inputMode="decimal"
            placeholder={t('€ 7,420')}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setExample(false);
              setError(null);
            }}
            required
          />
        </label>
        <label>
          {t('Read on')}
          <input
            className={bad('valueOn')}
            type="date"
            value={on}
            onChange={(e) => {
              setOn(e.target.value);
              setExample(false);
              setError(null);
            }}
            required
          />
        </label>
      </div>
      {s.exampleInvestment && (
        <p className="muted small">
          {rich('Nothing at hand? <a>Fill in an example figure</a> to see how it works.', {
            a: (text) => (
              <button type="button" className="link" data-investment-example onClick={fill}>
                {text}
              </button>
            ),
          })}
        </p>
      )}
      {error && <p className="error">{error.text}</p>}
      <div className="row">
        <button className="primary">{t('Save')}</button>
        <button type="button" onClick={onBack}>
          {t('Back')}
        </button>
      </div>
    </form>
  );
}
