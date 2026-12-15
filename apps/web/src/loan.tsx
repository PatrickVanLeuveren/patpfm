import { Term } from './term';
import { useState } from 'react';
import { api, day, money, money0 } from './api';
import { useData } from './usedata';
import { euros } from './mortgage';

const dateYear = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
const monthYear = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const asEuros = (cents?: number | null) => (cents == null ? '' : (cents / 100).toFixed(cents % 100 ? 2 : 0));

/** The kinds of debt the form offers, with a line on each. */
export const LOAN_KINDS: [string, string, string][] = [
  ['personal', 'Personal loan', 'A fixed amount, repaid in fixed monthly payments'],
  ['revolving', 'Revolving credit', 'A credit limit you can draw on again'],
  ['energy', 'Energy-saving loan', 'For example from the Warmtefonds, for solar panels or insulation'],
  ['study', 'Study debt', 'At DUO, repaid from your income'],
  ['family', 'From family or friends', 'Money you borrowed privately'],
  ['other', 'Something else', 'Another debt you pay off'],
];
export const loanKindName = (k: string) => LOAN_KINDS.find(([c]) => c === k)?.[1] ?? 'Loan';

/**
 * A debt paid off from outside, behind a recurring repayment: a loan from another lender, study debt,
 * an energy-saving loan, money from family. Bank data shows the repayment, not the debt: the app asks
 * whether it is one and what is still to repay, and shows what is left now, how much of a payment is
 * interest, the last payment and the interest still to pay. The app does not lend money.
 */
export function LoanPanel({ s, reload }: { s: any; reload: () => void }) {
  const [editing, setEditing] = useState(false);
  const forget = () => api(`/recurring/${s.id}/product`, { method: 'DELETE' }).then(reload);
  const dismiss = () =>
    api(`/recurring/${s.id}/product`, { method: 'PUT', body: { kind: 'loan', dismissed: true } }).then(reload);
  if (editing)
    return (
      <LoanForm
        s={s}
        onDone={() => {
          setEditing(false);
          reload();
        }}
        onBack={() => setEditing(false)}
      />
    );
  if (s.product?.kind === 'loan' && s.product.view)
    return <LoanCard s={s} onEdit={() => setEditing(true)} onForget={forget} />;
  if (s.dismissed && s.dismissedKind === 'loan')
    return (
      <p className="muted small" data-loan="dismissed">
        You said this is not a debt you pay off, so it stays an ordinary recurring payment.{' '}
        <button className="link" onClick={forget}>
          Undo
        </button>
      </p>
    );
  if (s.suggest === 'loan')
    return (
      <section className="card mortgage-ask" data-loan="ask">
        <h2>🧾 Is this a debt you are paying off?</h2>
        <p>
          {money(s.amount)} goes to {s.name} {s.cadence === 'monthly' ? 'every month' : 'regularly'}
          {s.purpose ? `, for ${s.purpose.toLowerCase()}` : ''}. Fill in what is still to repay from your statement, and
          the app shows what is left after each payment, how much of it is interest, and when you make the last one.
        </p>
        <div className="row">
          <button className="primary" onClick={() => setEditing(true)}>
            Yes, fill in what is left
          </button>
          <button onClick={dismiss}>It is not</button>
        </div>
      </section>
    );
  return null;
}

function LoanCard({ s, onEdit, onForget }: { s: any; onEdit: () => void; onForget: () => void }) {
  const v = s.product.view,
    total = v.paid.count + (v.paymentsLeft ?? 0);
  const per = s.cadence === 'monthly' ? 'a month' : 'each time';
  return (
    <section className="card mortgage" data-loan="card">
      <div className="card-head">
        <h2>
          Your {v.kind === 'family' ? 'debt' : 'loan'}{' '}
          <span className="muted small">
            · {loanKindName(v.kind).toLowerCase()}
            {s.purpose ? ` · ${s.purpose}` : ''}
          </span>
        </h2>
        <span className="tag">{s.product.example ? 'example figures' : 'from your own figures'}</span>
      </div>
      <table className="facts-table">
        <tbody>
          <tr data-loan-balance>
            <td>Still to repay</td>
            <td className="right">
              <b>{money(v.balance)}</b>
              {v.kind === 'revolving' && v.limit !== null ? (
                <>
                  <div className="deductible-bar" aria-hidden>
                    <i style={{ width: `${Math.min(100, v.limit ? (v.balance / v.limit) * 100 : 0)}%` }} />
                  </div>
                  <div className="muted small">
                    drawn of a {money0(v.limit)} limit · {money(v.available)} can be drawn again
                  </div>
                </>
              ) : (
                v.paymentsLeft !== null &&
                total > 0 && (
                  <>
                    <div className="deductible-bar" aria-hidden>
                      <i style={{ width: `${Math.min(100, (v.paid.count / total) * 100)}%` }} />
                    </div>
                    <div className="muted small">
                      payment {v.paid.count} of {total} paid
                    </div>
                  </>
                )
              )}
              {v.balance !== s.product.facts.balance && (
                <div className="muted small">
                  {money(s.product.facts.balance)} on {dateYear(s.product.facts.balanceOn)}, less the repayments since
                </div>
              )}
            </td>
          </tr>
          <tr data-loan-split>
            <td>A payment</td>
            <td className="right">
              <b>{money(v.payment)}</b> {per}
              <div className="muted small">
                {v.ratePct > 0
                  ? `${money(v.interest)} interest (${v.ratePct}%), ${money(v.repayment)} repayment`
                  : 'no interest: all of it is repayment'}
              </div>
            </td>
          </tr>
          {v.lastPayment && (
            <tr data-loan-last>
              <td>Last payment</td>
              <td className="right">
                <b>{monthYear(v.lastPayment)}</b>
                <div className="muted small">
                  {v.paymentsLeft} to go
                  {v.lastAmount !== null && v.lastAmount !== v.payment
                    ? `, the last one ${money(v.lastAmount)}`
                    : ''} ·{' '}
                  {v.lastSource === 'end_date'
                    ? 'by the end date of the pattern'
                    : 'worked out from what is left; your outlook stops it after that'}
                </div>
              </td>
            </tr>
          )}
          {v.interestLeft !== null && v.ratePct > 0 && (
            <tr data-loan-interest>
              <td>
                Interest still to pay <Term id="interest" />
              </td>
              <td className="right">
                {money0(v.interestLeft)}
                <div className="muted small">
                  if you keep paying {money(v.payment)} {per}
                </div>
              </td>
            </tr>
          )}
          {v.extra?.count > 0 && (
            <tr data-loan-extra>
              <td>Repaid extra</td>
              <td className="right">
                {money0(v.extra.amount)}
                <div className="muted small">
                  in {v.extra.count} payment{v.extra.count === 1 ? '' : 's'} to the same account, the last on{' '}
                  {day(v.extra.last)}; taken off what is left
                </div>
              </td>
            </tr>
          )}
          {v.paid.count > 0 && (
            <tr data-loan-paid>
              <td>Paid so far</td>
              <td className="right">
                {money0(v.paid.amount)}
                <div className="muted small">
                  in {v.paid.count} payment{v.paid.count === 1 ? '' : 's'} since {monthYear(v.paid.since)}, from your
                  bank
                </div>
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {v.note && (
        <div className="notice" data-loan-note>
          <p>{v.note}</p>
        </div>
      )}
      <p className="muted small">
        The debt as you entered it and the repayments your bank shows. The app does not lend money and this is not
        advice: your lender's statement is what counts.
      </p>
      <div className="row">
        <button onClick={onEdit}>Change</button>
        <button
          className="link"
          onClick={() => confirm('Forget this loan? It stays an ordinary recurring payment.') && onForget()}
        >
          Not a loan
        </button>
      </div>
    </section>
  );
}

function LoanForm({ s, onDone, onBack }: { s: any; onDone: () => void; onBack: () => void }) {
  const f = s.product?.kind === 'loan' ? s.product.facts : null,
    v = s.product?.kind === 'loan' ? s.product.view : null;
  const [kind, setKind] = useState<string>(f?.kind ?? s.exampleLoan?.kind ?? 'personal');
  // What is left now, not what it was when it was filled in.
  const [balance, setBalance] = useState(asEuros(v?.balance ?? null));
  const [rate, setRate] = useState(f ? String(f.ratePct) : '');
  const [limit, setLimit] = useState(asEuros(f?.limit));
  const [example, setExample] = useState(false);
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const mine = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    set(e.target.value);
    setExample(false);
    setError(null);
  };
  const ex = s.exampleLoans?.[kind];
  const fill = () => {
    setBalance(asEuros(ex.balance));
    setRate(String(ex.ratePct));
    setLimit(asEuros(ex.limit));
    setExample(true);
    setError(null);
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const facts = {
      kind,
      balance: balance.trim() ? euros(balance) : null,
      ratePct: rate.trim() ? Number(rate.replace(',', '.')) : 0,
      limit: kind === 'revolving' && limit.trim() ? euros(limit) : null,
    };
    api(`/recurring/${s.id}/product`, { method: 'PUT', body: { kind: 'loan', facts, example } })
      .then(onDone)
      .catch((x) => setError({ text: x.message, field: x.field }));
  };
  const bad = (k: string) => (error?.field === k ? 'bad' : '');
  return (
    <form className="card mortgage-form" data-loan="form" onSubmit={save}>
      <h2>What kind of debt is it?</h2>
      <p className="muted">Your lender's statement or app has the figures. Only you see this.</p>
      <fieldset className={`loan-kinds ${bad('kind')}`} data-loan-kinds>
        <legend>Kind</legend>
        {LOAN_KINDS.map(([k, name, line]) => (
          <label key={k}>
            <input
              type="radio"
              name="loan-kind"
              checked={kind === k}
              onChange={() => {
                setKind(k);
                setExample(false);
                setError(null);
              }}
              data-loan-kind={k}
            />
            <span>
              <b>{name}</b>
              <span className="muted small"> · {line}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="mortgage-fields">
        <label>
          {kind === 'revolving' ? 'Drawn now' : 'Still to repay'}
          <input
            className={bad('balance')}
            inputMode="decimal"
            placeholder="€"
            value={balance}
            onChange={mine(setBalance)}
            required
          />
        </label>
        <label>
          Interest a year <span className="muted small">(%, empty is none)</span>
          <input
            className={bad('ratePct')}
            inputMode="decimal"
            placeholder={kind === 'family' ? '0' : '%'}
            value={rate}
            onChange={mine(setRate)}
          />
        </label>
        {kind === 'revolving' && (
          <label>
            Credit limit <span className="muted small">(optional)</span>
            <input
              className={bad('limit')}
              inputMode="decimal"
              placeholder="€"
              value={limit}
              onChange={mine(setLimit)}
            />
          </label>
        )}
      </div>
      <p className="muted small">
        {s.endDate
          ? `The last payment comes from the end date of the pattern, ${dateYear(s.endDate)}.`
          : 'Without an end date on the pattern, the app works out the last payment from what is left.'}{' '}
        What it is for and the end date are under the pattern's details above.
      </p>
      {ex && (
        <p className="muted small">
          Nothing at hand?{' '}
          <button type="button" className="link" data-loan-example onClick={fill}>
            Fill in example figures
          </button>{' '}
          that fit this payment.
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

/** All repayments of debts from outside together on Recurring: what is still to repay, a month, and when the last one is paid. */
export function LoanSummary({ rows }: { rows: any[] }) {
  const { data } = useData<any>('/loans');
  const asked = rows.filter((s) => s.loan && s.product !== 'loan' && s.status === 'active' && s.direction === 'out');
  if (!data || (!data.items.length && !asked.length)) return null;
  return (
    <section className="card" data-loan-summary>
      <div className="row between">
        <h2>🧾 Repayments</h2>
        {data.items.length > 0 && (
          <span>
            <b>{money0(data.balance)}</b>{' '}
            <span className="muted">still to repay · {money0(data.perMonth)} a month</span>
          </span>
        )}
      </div>
      <p className="muted">
        {data.items.length ? (
          <>
            Debts you pay off to a lender, DUO or family, as you filled them in.
            {data.debtFree && (
              <>
                {' '}
                Debt-free in <b data-loan-debt-free>{monthYear(data.debtFree)}</b> if you keep paying like this.
              </>
            )}
          </>
        ) : (
          'These look like repayments of a debt. Open one to fill in what is still to repay.'
        )}
      </p>
      <table className="cards plain">
        <tbody>
          {data.items.map((l: any) => (
            <tr key={l.seriesId} data-loan-row>
              <td>
                <a className="plain" href={`#recurring/${l.seriesId}`}>
                  <b>{l.name}</b>
                </a>
                {l.purpose && <span className="tag purpose">{l.purpose}</span>}
                <div className="muted small">
                  {loanKindName(l.kind)}
                  {l.lastPayment ? ` · last payment ${monthYear(l.lastPayment)}` : ''}
                </div>
              </td>
              <td className="right nowrap">
                {money0(l.balance)}
                <div className="muted small">{money(l.perMonth)} a month</div>
              </td>
            </tr>
          ))}
          {asked.map((s) => (
            <tr key={s.id}>
              <td>
                <span className="ava inline">{s.icon}</span>
                <a className="plain" href={`#recurring/${s.id}`}>
                  <b>{s.name}</b>
                </a>
                <span className="tag">not told yet</span>
                <div className="muted small">{s.purpose ?? s.category}</div>
              </td>
              <td className="right nowrap">{money(Number(s.amount))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
