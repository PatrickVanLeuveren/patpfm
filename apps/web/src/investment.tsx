import { useState } from 'react';
import { api, money0, todayIs } from './api';
import { euros } from './mortgage';

/** A date with its year: values are read months apart. */
const dateYear = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString('en-GB', {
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
        You said this is not an investment plan, so it stays an ordinary recurring payment.{' '}
        <button className="link" onClick={forget}>
          Undo
        </button>
      </p>
    );
  if (s.suggest === 'investment') {
    const v = s.investment;
    return (
      <section className="card mortgage-ask" data-investment="ask">
        <h2>📈 Is this an investment plan?</h2>
        <p>
          {s.amount ? (
            <>
              {money0(s.amount)} goes to {s.name}{' '}
            </>
          ) : (
            <>Money goes to {s.name} </>
          )}
          {s.cadence === 'monthly' ? 'every month' : 'regularly'}
          {v?.deposits ? (
            <>
              : {money0(v.putIn)} in {v.deposits} deposits{v.firstOn ? ` since ${dateYear(v.firstOn)}` : ''}
            </>
          ) : null}
          . If it is, the app keeps count of what you put in, and next to it what it is worth when you fill that in from
          your provider's app.
        </p>
        <div className="row">
          <button className="primary" data-investment-yes onClick={() => put({ facts: {} })}>
            Yes, keep count
          </button>
          <button onClick={() => put({ dismissed: true })}>It is not</button>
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
          Your investment plan <span className="muted small">· {s.name}</span>
        </h2>
        <span>
          <a className="small all-parts" href="#investments">
            Funds and value ›
          </a>
          <span className="tag">
            {v.value == null
              ? 'deposits from your bank'
              : s.product.example
                ? 'example figures'
                : 'value from your own figure'}
          </span>
        </span>
      </div>
      <table className="facts-table">
        <tbody>
          <tr data-investment-put-in>
            <td>Put in so far</td>
            <td className="right">
              <b>{money0(v.putIn - v.takenOut)}</b>
              <div className="muted small">
                {v.deposits} deposit{v.deposits === 1 ? '' : 's'}
                {v.firstOn ? ` since ${dateYear(v.firstOn)}` : ''}
                {v.takenOut > 0 ? `, ${money0(v.takenOut)} came back` : ''}, from your bank
              </div>
            </td>
          </tr>
          {v.value != null ? (
            <>
              <tr data-investment-value>
                <td>Worth</td>
                <td className="right">
                  <b>{money0(v.value)}</b>
                  <div className="muted small">on {dateYear(v.valueOn)}, by your own figure</div>
                </td>
              </tr>
              <tr data-investment-difference>
                <td>Difference</td>
                <td className="right">
                  <b>{signed0(v.difference)}</b>
                  {pct != null && (
                    <span className="muted small">
                      {' '}
                      ({pct >= 0 ? '+' : ''}
                      {pct}%)
                    </span>
                  )}
                  <div className="muted small">against {money0(v.netAtValue)} put in up to that day</div>
                </td>
              </tr>
              {v.sinceValue !== 0 && (
                <tr>
                  <td>Since then</td>
                  <td className="right">
                    {money0(v.sinceValue)} put in<div className="muted small">not in that value yet</div>
                  </td>
                </tr>
              )}
            </>
          ) : (
            <tr data-investment-value>
              <td>Worth</td>
              <td className="right">
                <span className="muted">not filled in</span>{' '}
                <button className="link" onClick={onEdit}>
                  Fill it in
                </button>
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {v.stale && (
        <div className="notice" data-investment-stale>
          <p>
            Your figure is from {dateYear(v.valueOn)}, more than three months ago. Look up what it is worth today in
            your provider's app and fill it in.
          </p>
        </div>
      )}
      {history.length > 0 && (
        <details className="investment-history">
          <summary className="muted small">Earlier values ({history.length})</summary>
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
        The bank shows what you put in, not what it is worth: the value is the figure you enter. These are your own
        numbers, not advice. Investing carries risk: the value can go down as well as up.
      </p>
      <div className="row">
        <button onClick={onEdit}>{v.value == null ? 'Fill in the value' : 'Update the value'}</button>
        <button
          className="link"
          onClick={() => confirm('Forget this investment plan? It stays an ordinary recurring payment.') && onForget()}
        >
          Not an investment plan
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
      <h2>What is it worth?</h2>
      <p className="muted">
        Your provider's app or yearly statement shows it. Fill in the value and the day you read it; the earlier value
        is kept, so you see how it went.
      </p>
      <div className="mortgage-fields">
        <label>
          Value
          <input
            className={bad('value')}
            inputMode="decimal"
            placeholder="€ 7,420"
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
          Read on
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
          Nothing at hand?{' '}
          <button type="button" className="link" data-investment-example onClick={fill}>
            Fill in an example figure
          </button>{' '}
          to see how it works.
        </p>
      )}
      {error && <p className="error">{error.text}</p>}
      <div className="row">
        <button className="primary">Save</button>
        <button type="button" onClick={onBack}>
          Back
        </button>
      </div>
    </form>
  );
}
