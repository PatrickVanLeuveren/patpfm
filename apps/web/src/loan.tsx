import { Term } from './term';
import { useState } from 'react';
import { api, day, money, money0, monthYear } from './api';
import { useData } from './usedata';
import { euros } from './mortgage';
import { locale, plural, rich, t } from './i18n';

const dateYear = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
const asEuros = (cents?: number | null) => (cents == null ? '' : (cents / 100).toFixed(cents % 100 ? 2 : 0));

/** The kinds of debt the form offers, with a line on each. */
export const LOAN_KINDS: [string, string, string][] = [
  ['personal', t('Personal loan'), t('A fixed amount, repaid in fixed monthly payments')],
  ['revolving', t('Revolving credit'), t('A credit limit you can draw on again')],
  ['energy', t('Energy-saving loan'), t('For example from the Warmtefonds, for solar panels or insulation')],
  ['study', t('Study debt'), t('At DUO, repaid from your income')],
  ['family', t('From family or friends'), t('Money you borrowed privately')],
  ['other', t('Something else'), t('Another debt you pay off')],
];
export const loanKindName = (k: string) => LOAN_KINDS.find(([c]) => c === k)?.[1] ?? t('Loan');
/** "€ 120 goes to Lender every month", the start of the question about a payment. */
const goesTo = (s: { amount: number; name: string; cadence: string }) =>
  s.cadence === 'monthly'
    ? t('{amount} goes to {name} every month', { amount: money(s.amount), name: s.name })
    : t('{amount} goes to {name} regularly', { amount: money(s.amount), name: s.name });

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
        {t('You said this is not a debt you pay off, so it stays an ordinary recurring payment.')}{' '}
        <button className="link" onClick={forget}>
          {t('Undo')}
        </button>
      </p>
    );
  if (s.suggest === 'loan')
    return (
      <section className="card mortgage-ask" data-loan="ask">
        <h2>{t('🧾 Is this a debt you are paying off?')}</h2>
        <p>
          {s.purpose
            ? t('{start}, for {purpose}.', { start: goesTo(s), purpose: s.purpose.toLowerCase() })
            : `${goesTo(s)}.`}{' '}
          {t(
            'Fill in what is still to repay from your statement, and the app shows what is left after each payment, how much of it is interest, and when you make the last one.',
          )}
        </p>
        <div className="row">
          <button className="primary" onClick={() => setEditing(true)}>
            {t('Yes, fill in what is left')}
          </button>
          <button onClick={dismiss}>{t('It is not')}</button>
        </div>
      </section>
    );
  return null;
}

function LoanCard({ s, onEdit, onForget }: { s: any; onEdit: () => void; onForget: () => void }) {
  const v = s.product.view,
    total = v.paid.count + (v.paymentsLeft ?? 0);
  const monthly = s.cadence === 'monthly';
  return (
    <section className="card mortgage" data-loan="card">
      <div className="card-head">
        <h2>
          {v.kind === 'family' ? t('Your debt') : t('Your loan')}{' '}
          <span className="muted small">
            · {loanKindName(v.kind).toLowerCase()}
            {s.purpose ? ` · ${s.purpose}` : ''}
          </span>
        </h2>
        <span className="tag">{s.product.example ? t('example figures') : t('from your own figures')}</span>
      </div>
      <table className="facts-table">
        <tbody>
          <tr data-loan-balance>
            <td>{t('Still to repay')}</td>
            <td className="right">
              <b>{money(v.balance)}</b>
              {v.kind === 'revolving' && v.limit !== null ? (
                <>
                  <div className="deductible-bar" aria-hidden>
                    <i style={{ width: `${Math.min(100, v.limit ? (v.balance / v.limit) * 100 : 0)}%` }} />
                  </div>
                  <div className="muted small">
                    {t('drawn of a {limit} limit · {available} can be drawn again', {
                      limit: money0(v.limit),
                      available: money(v.available),
                    })}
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
                      {t('payment {n} of {total} paid', { n: v.paid.count, total })}
                    </div>
                  </>
                )
              )}
              {v.balance !== s.product.facts.balance && (
                <div className="muted small">
                  {t('{amount} on {date}, less the repayments since', {
                    amount: money(s.product.facts.balance),
                    date: dateYear(s.product.facts.balanceOn),
                  })}
                </div>
              )}
            </td>
          </tr>
          <tr data-loan-split>
            <td>{t('A payment')}</td>
            <td className="right">
              {monthly
                ? rich('<b>{amount}</b> a month', { b: (text) => <b>{text}</b>, amount: money(v.payment) })
                : rich('<b>{amount}</b> each time', { b: (text) => <b>{text}</b>, amount: money(v.payment) })}
              <div className="muted small">
                {v.ratePct > 0
                  ? t('{interest} interest ({rate}%), {repayment} repayment', {
                      interest: money(v.interest),
                      rate: Number(v.ratePct).toLocaleString(locale),
                      repayment: money(v.repayment),
                    })
                  : t('no interest: all of it is repayment')}
              </div>
            </td>
          </tr>
          {v.lastPayment && (
            <tr data-loan-last>
              <td>{t('Last payment')}</td>
              <td className="right">
                <b>{monthYear(v.lastPayment)}</b>
                <div className="muted small">
                  {v.lastAmount !== null && v.lastAmount !== v.payment
                    ? t('{n} to go, the last one {amount}', { n: v.paymentsLeft, amount: money(v.lastAmount) })
                    : t('{n} to go', { n: v.paymentsLeft })}{' '}
                  ·{' '}
                  {v.lastSource === 'end_date'
                    ? t('by the end date of the pattern')
                    : t('worked out from what is left; your outlook stops it after that')}
                </div>
              </td>
            </tr>
          )}
          {v.interestLeft !== null && v.ratePct > 0 && (
            <tr data-loan-interest>
              <td>
                {t('Interest still to pay')} <Term id="interest" />
              </td>
              <td className="right">
                {money0(v.interestLeft)}
                <div className="muted small">
                  {monthly
                    ? t('if you keep paying {amount} a month', { amount: money(v.payment) })
                    : t('if you keep paying {amount} each time', { amount: money(v.payment) })}
                </div>
              </td>
            </tr>
          )}
          {v.extra?.count > 0 && (
            <tr data-loan-extra>
              <td>{t('Repaid extra')}</td>
              <td className="right">
                {money0(v.extra.amount)}
                <div className="muted small">
                  {plural(
                    v.extra.count,
                    'in {n} payment to the same account, the last on {date}; taken off what is left',
                    'in {n} payments to the same account, the last on {date}; taken off what is left',
                    { date: day(v.extra.last) },
                  )}
                </div>
              </td>
            </tr>
          )}
          {v.paid.count > 0 && (
            <tr data-loan-paid>
              <td>{t('Paid so far')}</td>
              <td className="right">
                {money0(v.paid.amount)}
                <div className="muted small">
                  {plural(
                    v.paid.count,
                    'in {n} payment since {month}, from your bank',
                    'in {n} payments since {month}, from your bank',
                    { month: monthYear(v.paid.since) },
                  )}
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
        {t(
          "The debt as you entered it and the repayments your bank shows. The app does not lend money and this is not advice: your lender's statement is what counts.",
        )}
      </p>
      <div className="row">
        <button onClick={onEdit}>{t('Change')}</button>
        <button
          className="link"
          onClick={() => confirm(t('Forget this loan? It stays an ordinary recurring payment.')) && onForget()}
        >
          {t('Not a loan')}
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
      <h2>{t('What kind of debt is it?')}</h2>
      <p className="muted">{t("Your lender's statement or app has the figures. Only you see this.")}</p>
      <fieldset className={`loan-kinds ${bad('kind')}`} data-loan-kinds>
        <legend>{t('Kind')}</legend>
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
          {kind === 'revolving' ? t('Drawn now') : t('Still to repay')}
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
          {t('Interest a year')} <span className="muted small">{t('(%, empty is none)')}</span>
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
            {t('Credit limit')} <span className="muted small">{t('(optional)')}</span>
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
          ? t('The last payment comes from the end date of the pattern, {date}.', { date: dateYear(s.endDate) })
          : t('Without an end date on the pattern, the app works out the last payment from what is left.')}{' '}
        {t("What it is for and the end date are under the pattern's details above.")}
      </p>
      {ex && (
        <p className="muted small">
          {rich('Nothing at hand? <a>Fill in example figures</a> that fit this payment.', {
            a: (text) => (
              <button type="button" className="link" data-loan-example onClick={fill}>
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

/** All repayments of debts from outside together on Recurring: what is still to repay, a month, and when the last one is paid. */
export function LoanSummary({ rows }: { rows: any[] }) {
  const { data } = useData<any>('/loans');
  const asked = rows.filter((s) => s.loan && s.product !== 'loan' && s.status === 'active' && s.direction === 'out');
  if (!data || (!data.items.length && !asked.length)) return null;
  return (
    <section className="card" data-loan-summary>
      <div className="row between">
        <h2>{t('🧾 Repayments')}</h2>
        {data.items.length > 0 && (
          <span>
            <b>{money0(data.balance)}</b>{' '}
            <span className="muted">{t('still to repay · {amount} a month', { amount: money0(data.perMonth) })}</span>
          </span>
        )}
      </div>
      <p className="muted">
        {data.items.length ? (
          <>
            {t('Debts you pay off to a lender, DUO or family, as you filled them in.')}
            {data.debtFree && (
              <>
                {' '}
                {rich('Debt-free in <b>{month}</b> if you keep paying like this.', {
                  b: (text) => <b data-loan-debt-free>{text}</b>,
                  month: monthYear(data.debtFree),
                })}
              </>
            )}
          </>
        ) : (
          t('These look like repayments of a debt. Open one to fill in what is still to repay.')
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
                  {l.lastPayment ? ` · ${t('last payment {month}', { month: monthYear(l.lastPayment) })}` : ''}
                </div>
              </td>
              <td className="right nowrap">
                {money0(l.balance)}
                <div className="muted small">{t('{amount} a month', { amount: money(l.perMonth) })}</div>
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
                <span className="tag">{t('not told yet')}</span>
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
