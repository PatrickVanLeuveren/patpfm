import { useState } from 'react';
import { api, money, money0, monthYear } from './api';

/** "376,155", "376.155" and "376155" are all whole euros; only two digits at the end after a point or comma are cents. */
export const euros = (s: string) => {
  const v = s.replace(/[\s€]/g, ''),
    cents = /[.,]\d{2}$/.test(v) ? v.slice(-2) : '';
  return Number((cents ? v.slice(0, -3) : v).replace(/[.,]/g, '')) * 100 + Number(cents || 0);
};
const percent = (s: string) => Number(s.replace(/[\s%]/g, '').replace(',', '.'));
const asEuros = (cents?: number | null) => (cents ? String(Math.round(cents / 100)) : '');
const asPct = (p?: number | null) => (p == null ? '' : String(p));
const pct = (p: number) => `${p.toFixed(2).replace(/0$/, '')}%`;
/** A date with its year: these are months or years ahead. */
const dateYear = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

type MType = 'annuity' | 'linear' | 'interest_only' | 'savings';
/** The ways to repay, as the form offers them. */
const TYPES: [MType, string, string][] = [
  ['annuity', 'Annuity', 'the same payment every month: less interest and more repayment over time'],
  ['linear', 'Linear', 'the same repayment every month: the payment falls a little each month'],
  ['interest_only', 'Interest only', 'nothing is repaid; there may be a date when the whole loan is due at once'],
  ['savings', 'Savings mortgage', 'interest only, with a blocked savings account that pays it off on a target date'],
];
const TYPE_NAME: Record<MType, string> = {
  annuity: 'annuity',
  linear: 'linear',
  interest_only: 'interest only',
  savings: 'savings mortgage',
};

/**
 * The mortgage behind a recurring payment. Bank data shows only the payment: the app asks whether
 * it is a mortgage, then for three facts from the papers, and shows what follows from them here,
 * in the outlook and in a nudge before the fixed rate ends.
 */
export function MortgagePanel({ s, reload }: { s: any; reload: () => void }) {
  const [editing, setEditing] = useState(false);
  const forget = () => api(`/recurring/${s.id}/product`, { method: 'DELETE' }).then(reload);
  const dismiss = () =>
    api(`/recurring/${s.id}/product`, { method: 'PUT', body: { kind: 'mortgage', dismissed: true } }).then(reload);
  if (editing)
    return (
      <MortgageForm
        s={s}
        onDone={() => {
          setEditing(false);
          reload();
        }}
        onBack={() => setEditing(false)}
      />
    );
  if (s.product?.kind === 'mortgage' && s.product.view)
    return <MortgageCard s={s} onEdit={() => setEditing(true)} onForget={forget} reload={reload} />;
  if (s.dismissed && (s.dismissedKind ?? 'mortgage') === 'mortgage')
    return (
      <p className="muted small" data-mortgage="dismissed">
        You said this is not a mortgage, so it stays an ordinary recurring payment.{' '}
        <button className="link" onClick={forget}>
          Undo
        </button>
      </p>
    );
  if (s.suggest === 'mortgage')
    return (
      <section className="card mortgage-ask" data-mortgage="ask">
        <h2>🏠 Is this your mortgage?</h2>
        <p>
          A monthly payment to a mortgage lender, {money(s.amount)} each month. With three facts from your mortgage
          papers the app shows what is left to repay, and warns you before the payment changes when your fixed rate
          ends.
        </p>
        {s.fromPlan && (
          <p className="small" data-mortgage-from-plan>
            🏡 What you worked out when buying your home is filled in: {money0(s.fromPlan.balance)} left at{' '}
            {asPct(s.fromPlan.ratePct)}%. Check it against your papers.
          </p>
        )}
        <div className="row">
          <button className="primary" onClick={() => setEditing(true)}>
            Yes, add the facts
          </button>
          <button onClick={dismiss}>It is not</button>
        </div>
      </section>
    );
  return null;
}

function MortgageCard({
  s,
  onEdit,
  onForget,
  reload,
}: {
  s: any;
  onEdit: () => void;
  onForget: () => void;
  reload: () => void;
}) {
  const f = s.product.facts,
    v = s.product.view,
    sim = s.product.simulation;
  if (v.savings) return <SavingsCard s={s} onEdit={onEdit} onForget={onForget} />;
  // With the switch on, the card shows the mortgage as if the lender had processed what was paid extra.
  const simOn = !!(sim?.on && sim.possible && sim.after);
  const balance = simOn ? sim.after.balance : f.balance;
  const type: MType = f.type ?? 'annuity',
    io = v.interestOnly;
  const years = v.monthsLeft ? Math.floor(v.monthsLeft / 12) : 0,
    months = v.monthsLeft ? v.monthsLeft % 12 : 0;
  const togo = (
    <span className="muted small">
      ({years} years{months ? ` ${months} months` : ''} to go)
    </span>
  );
  const soon = v.newPayment != null && v.monthsToRateEnd <= 12;
  return (
    <section className="card mortgage" data-mortgage="card" data-mortgage-type={type}>
      <div className="card-head">
        <h2>
          Your mortgage <span className="muted small">· {TYPE_NAME[type]}</span>
        </h2>
        <span>
          <a className="small all-parts" href="#mortgage">
            All loan parts ›
          </a>
          <span className="tag">{s.product.example ? 'example figures' : 'from your own figures'}</span>
          {simOn && (
            <span className="tag sim-tag" data-sim-tag>
              simulated
            </span>
          )}
        </span>
      </div>
      <table className="facts-table">
        <tbody>
          <tr>
            <td>{io ? 'The loan' : 'Still to repay'}</td>
            <td className="right">
              <b>{money0(balance)}</b>
              {simOn && (
                <div className="muted small">
                  {money0(f.balance)} as you filled it in, minus {money0(sim.total)} paid extra
                </div>
              )}
            </td>
          </tr>
          <tr>
            <td>Of each payment</td>
            <td className="right">
              {io ? (
                <>{money0(v.interest)} interest, nothing is repaid</>
              ) : (
                <>
                  {money0(v.interest)} interest, {money0(v.repayment)} repayment
                </>
              )}
              {type === 'linear' && v.monthlyDrop > 0 && (
                <div className="muted small">
                  the repayment stays the same; the payment falls by about {money(v.monthlyDrop)} a month
                </div>
              )}
            </td>
          </tr>
          <tr>
            <td>Rate</td>
            <td className="right">
              {pct(f.ratePct)}, {v.rateEnded ? 'the fixed period ended on' : 'fixed until'} {dateYear(f.fixedUntil)}
            </td>
          </tr>
          {io ? (
            <tr data-mortgage-end>
              <td>Repaid</td>
              <td className="right">
                {io.endDate ? (
                  <>
                    at once on <b>{dateYear(io.endDate)}</b> {togo}
                  </>
                ) : (
                  'no end date: the loan stays until you sell the home or arrange otherwise'
                )}
              </td>
            </tr>
          ) : (
            <tr>
              <td>Mortgage-free</td>
              <td className="right">
                {v.payoffDate ? (
                  <>
                    {monthYear(v.payoffDate)} {togo}
                  </>
                ) : (
                  'never at this payment: it does not cover the interest'
                )}
              </td>
            </tr>
          )}
          {v.ltv != null && (
            <tr>
              <td>Loan to value</td>
              <td className="right">
                <b>{v.ltv}%</b> <span className="muted small">· {money0(v.equity)} of the home is yours</span>
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {soon && (
        <div className="notice mortgage-warn" data-mortgage-warn>
          <h3>Your fixed rate ends {v.monthsToRateEnd <= 1 ? 'next month' : `in ${v.monthsToRateEnd} months`}.</h3>
          <p>
            At {pct(v.newRatePct)}
            {v.newRateIsExample
              ? ' (what a new 10-year fixed rate costs in this example)'
              : ' (the rate you expect)'}{' '}
            your payment would be about <b>{money0(v.newPayment)}</b>:{' '}
            <b>
              {v.change >= 0 ? '+' : '−'}
              {money0(Math.abs(v.change))}
            </b>{' '}
            a month. Your outlook counts with the new amount from {dateYear(f.fixedUntil)}.
          </p>
        </div>
      )}
      {io?.endDate && (
        <div className={io.monthsToEnd <= 24 ? 'notice mortgage-warn' : 'mortgage-note'} data-mortgage-due>
          <h3>
            {money0(io.dueAtEnd)} due at once on {dateYear(io.endDate)}
          </h3>
          <p>
            An interest-only loan is not repaid along the way. To have the whole amount by then you would set aside
            about <b>{money0(io.saveMonthly)}</b> a month from now; otherwise arrange a new mortgage with your lender in
            time. Your outlook counts with the full amount in that month, and a nudge comes two years, one year and
            three months before.
          </p>
        </div>
      )}
      {v.rateEnded && (
        <div className="notice">
          <p>
            Your fixed period ended. Enter the rate your lender gave you, so the figures and the outlook stay right.
          </p>
        </div>
      )}
      {sim?.total > 0 && <SimulateBlock id={s.id} sim={sim} type={type} onEdit={onEdit} reload={reload} />}
      <p className="muted small">
        Worked out from the facts you entered and the payment in your transactions, as{' '}
        {type === 'annuity' ? 'an annuity' : type === 'linear' ? 'a linear mortgage' : 'an interest-only loan'}.
        Calculations, not advice: your lender's offer decides.
      </p>
      <div className="row">
        <button onClick={onEdit}>Change the figures</button>
        <button
          className="link"
          onClick={() => confirm('Forget the mortgage facts? It stays an ordinary recurring payment.') && onForget()}
        >
          Not a mortgage
        </button>
      </div>
    </section>
  );
}

const monthsText = (n: number | null) =>
  n == null
    ? 'never'
    : n === 0
      ? 'now'
      : `${Math.floor(n / 12) ? `${Math.floor(n / 12)} yr` : ''}${n % 12 ? ` ${n % 12} mo` : ''}`.trim();

/**
 * Extra repayments the lender has not processed yet: the app only sends payment orders, so the balance
 * stays as filled in until the lender confirms. A switch shows it as processed, on the card and in the
 * outlook, as a lower payment or a shorter term; the facts themselves stay as they are.
 */
function SimulateBlock({
  id,
  sim,
  type,
  onEdit,
  reload,
}: {
  id: string;
  sim: any;
  type: MType;
  onEdit: () => void;
  reload: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const save = (body: { on: boolean; mode?: string }) => {
    setBusy(true);
    api(`/recurring/${id}/simulate`, { method: 'PUT', body })
      .then(reload)
      .finally(() => setBusy(false));
  };
  const b = sim.before,
    a = sim.after;
  const rows: [string, string, string, boolean][] = a
    ? [
        ['Still to repay', money0(b.balance), money0(a.balance), a.balance !== b.balance],
        ['Each month', money0(b.payment), a.payment === 0 ? 'nothing' : money0(a.payment), a.payment !== b.payment],
        ['Of which interest', money0(b.interest), money0(a.interest), a.interest !== b.interest],
        [
          type === 'interest_only' ? 'Payments to go' : 'Mortgage-free',
          type === 'interest_only' ? monthsText(b.monthsLeft) : b.payoffDate ? monthYear(b.payoffDate) : 'never',
          a.balance === 0
            ? 'paid off'
            : type === 'interest_only'
              ? monthsText(a.monthsLeft)
              : a.payoffDate
                ? monthYear(a.payoffDate)
                : 'never',
          a.payoffDate !== b.payoffDate,
        ],
        [
          'Interest still to pay',
          b.interestLeft == null ? '—' : money0(b.interestLeft),
          a.interestLeft == null ? '—' : money0(a.interestLeft),
          b.interestLeft != null && a.interestLeft != null && a.interestLeft !== b.interestLeft,
        ],
      ]
    : [];
  const saved = a && b.interestLeft != null && a.interestLeft != null ? b.interestLeft - a.interestLeft : null;
  return (
    <div className="mortgage-sim" data-mortgage-sim data-on={String(!!sim.on)}>
      <h3>Paid extra: {money0(sim.total)}</h3>
      <p className="muted small">
        {sim.extras.length === 1 ? 'A payment' : `${sim.extras.length} payments`} to your lender since you filled in the
        balance: {sim.extras.map((e: any) => `${dateYear(e.date)} ${money0(e.amount)}`).join(', ')}. The app only sends
        the order; your lender takes it off the balance once it is in.
      </p>
      {!sim.possible ? (
        <p className="small" data-sim-reason>
          {sim.reason}
        </p>
      ) : (
        <>
          <label className="count-switch sim-switch">
            <span>Show it as processed by your lender</span>
            <button
              className={`switch ${sim.on ? 'on' : ''}`}
              role="switch"
              aria-checked={!!sim.on}
              aria-label="Show the extra repayment as processed by your lender"
              disabled={busy}
              onClick={() => save({ on: !sim.on })}
              data-sim-switch
            >
              <i />
            </button>
          </label>
          {sim.modeMatters && (
            <div className="sim-mode">
              <span className="muted small">Your lender</span>
              <div className="seg" role="group" aria-label="What your lender does with it">
                <button
                  className={sim.mode === 'payment' ? 'on' : ''}
                  aria-pressed={sim.mode === 'payment'}
                  disabled={busy}
                  onClick={() => save({ on: sim.on, mode: 'payment' })}
                  data-sim-mode="payment"
                >
                  lowers the payment
                </button>
                <button
                  className={sim.mode === 'term' ? 'on' : ''}
                  aria-pressed={sim.mode === 'term'}
                  disabled={busy}
                  onClick={() => save({ on: sim.on, mode: 'term' })}
                  data-sim-mode="term"
                >
                  shortens the term
                </button>
              </div>
            </div>
          )}
          <table className="facts-table sim-table">
            <thead>
              <tr>
                <th></th>
                <th className="right">as filled in</th>
                <th className="right">processed</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([l, x, y, changed]) => (
                <tr key={l}>
                  <td>{l}</td>
                  <td className="right muted">{x}</td>
                  <td className="right">{changed ? <b>{y}</b> : y}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {saved != null && saved > 0 && (
            <p className="good small" data-sim-saved>
              ✓ About {money0(saved)} less interest in total
              {sim.mode === 'term' && sim.modeMatters ? ', and done sooner' : ''}.
            </p>
          )}
          <p className="muted small">
            {sim.on
              ? 'Simulated: the card and your outlook count with it from your next payment. '
              : 'Switch it on to see it on the card and in your outlook now. '}
            When your lender confirms the new balance,{' '}
            <button className="link" onClick={onEdit}>
              fill it in
            </button>
            : the simulation then ends by itself.
          </p>
        </>
      )}
    </div>
  );
}

const KEW_NAME: Record<string, string> = {
  kew: 'kapitaalverzekering eigen woning (KEW)',
  sew: 'spaarrekening eigen woning (SEW)',
  bew: 'beleggingsrecht eigen woning (BEW)',
};

/**
 * The tax at the payout of the savings of a savings mortgage from before 2013 (KEW, SEW or BEW): the exemption, the
 * accrued interest above it by the Belastingdienst's formula, and the conditions with what the bank data can and can't show.
 */
function KewBlock({ k, onEdit }: { k: any; onEdit: () => void }) {
  const mark = (ok: boolean | null) => (ok === true ? '✓' : ok === false ? '✗' : '?');
  return (
    <div className="notice" data-kew>
      <h3>
        Tax at the payout <span className="muted small">· {KEW_NAME[k.product]}</span>
      </h3>
      {!k.eligible ? (
        <p data-kew-verdict>
          This started in 2013 or later. Since 2013 no new KEW, SEW or BEW can be taken out, so the savings count in box
          3 and there is no exemption at the payout.
        </p>
      ) : k.taxFree ? (
        <p data-kew-verdict>
          ✓ <b>No income tax expected.</b> The payout of {money0(k.payout)} stays within your exemption of{' '}
          {money0(k.available)}
          {k.partner ? ' (you and your partner each have one)' : ''}, as long as the conditions below hold.
        </p>
      ) : k.taxable !== null ? (
        <p data-kew-verdict>
          About <b>{money0(k.taxable)}</b> of accrued interest is above your exemption of {money0(k.available)} and is
          taxed in box 1, as income from your home. That is (payout − exemption) ÷ payout × interest: (
          {money0(k.payout)} − {money0(k.available)}) ÷ {money0(k.payout)} × {money0(k.interest)}.
        </p>
      ) : (
        <p data-kew-verdict>
          The payout of {money0(k.payout)} is more than your exemption of {money0(k.available)}.{' '}
          <button className="link" onClick={onEdit}>
            Fill in the premiums paid
          </button>{' '}
          from your yearly statement to see the interest that is taxed.
        </p>
      )}
      {k.eligible && (
        <p className="muted small">
          Exemption: €{(k.exemption / 100).toLocaleString('en-IE')} {k.partner ? 'for the two of you' : 'per person'},
          once in a lifetime
          {k.exemptionKnown
            ? ` (${k.year})`
            : `, the 2026 amount: it rises with inflation, so in ${k.year} it will be a little higher`}
          . It never covers more than the payout repays of the loan.
          {k.premiums !== null &&
            ` Premiums by then: ${money0(k.premiums)}, so ${money0(k.interest)} of the payout is interest.`}
        </p>
      )}
      <ul className="kew-conditions" data-kew-conditions>
        {k.conditions.map((c: any) => (
          <li key={c.key} data-ok={String(c.ok)}>
            <span aria-hidden>{mark(c.ok)}</span> {c.text}
          </li>
        ))}
      </ul>
      <p className="muted small">
        The rules of the Belastingdienst for 2026. The app works it out from your figures; it does not fill in your tax
        return and this is not tax advice. Your provider's statement at the payout gives the exact amounts.
      </p>
    </div>
  );
}

/** The card of a savings mortgage: an interest-only loan and the blocked savings that pay it off at the target date. */
function SavingsCard({ s, onEdit, onForget }: { s: any; onEdit: () => void; onForget: () => void }) {
  const f = s.product.facts,
    v = s.product.view,
    sv = v.savings;
  const years = Math.floor(sv.monthsToTarget / 12),
    months = sv.monthsToTarget % 12;
  const short = sv.shortfall > 0;
  const soon = v.newPayment != null && v.monthsToRateEnd <= 12;
  return (
    <section className="card mortgage" data-mortgage="card" data-mortgage-type="savings">
      <div className="card-head">
        <h2>Your savings mortgage</h2>
        <span>
          <a className="small all-parts" href="#mortgage">
            All loan parts ›
          </a>
          <span className="tag">{s.product.example ? 'example figures' : 'from your own figures'}</span>
        </span>
      </div>
      <table className="facts-table">
        <tbody>
          <tr>
            <td>Loan, interest only</td>
            <td className="right">
              <b>{money0(f.balance)}</b>{' '}
              <span className="muted small">
                at {pct(f.ratePct)}, {v.rateEnded ? 'fixed period ended' : `fixed until ${dateYear(f.fixedUntil)}`}
              </span>
            </td>
          </tr>
          <tr>
            <td>Of each payment</td>
            <td className="right">
              {money0(v.interest)} interest, {money0(sv.deposit)} into the savings
            </td>
          </tr>
          <tr>
            <td>Blocked savings</td>
            <td className="right">
              <b>{money0(sv.balance)}</b>{' '}
              <span className="muted small">
                at {pct(sv.ratePct)}, earning {money0(sv.earned)} a month
              </span>
            </td>
          </tr>
          <tr>
            <td>What it really costs</td>
            <td className="right">
              <b>{money0(sv.netCost)}</b> a month{' '}
              <span className="muted small">(interest paid minus interest earned)</span>
            </td>
          </tr>
          <tr>
            <td>On {dateYear(sv.targetDate)}</td>
            <td className="right">
              expected <b>{money0(sv.projected)}</b> of the {money0(sv.target)} target{' '}
              <span className="muted small">
                ({years} years{months ? ` ${months} months` : ''} to go)
              </span>
            </td>
          </tr>
          <tr>
            <td>Mortgage-free</td>
            <td className="right">
              {sv.loanLeft === 0 ? (
                <>
                  {monthYear(sv.targetDate)} <span className="muted small">the savings pay off the loan</span>
                </>
              ) : (
                <>not yet: {money0(sv.loanLeft)} stays a loan</>
              )}
            </td>
          </tr>
          <tr data-payout>
            <td>After the payout</td>
            <td className="right">
              from {monthYear(sv.payoutFrom)}:{' '}
              <b>{sv.paymentAfter === 0 ? 'nothing to pay' : `${money0(sv.paymentAfter)} a month`}</b>
              <div className="muted small">
                {sv.loanLeft === 0
                  ? `the ${money0(sv.depositStops)} deposit and the ${money0(sv.interestBefore)} interest stop`
                  : `the ${money0(sv.depositStops)} deposit stops, the interest drops by ${money0(sv.interestStops)}`}
                : {money0(sv.paymentBefore - sv.paymentAfter)} a month less
              </div>
            </td>
          </tr>
          {v.ltv != null && (
            <tr>
              <td>Loan to value</td>
              <td className="right">
                <b>{v.ltv}%</b>{' '}
                <span className="muted small">· loan minus savings · {money0(v.equity)} of the home is yours</span>
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <div
        className="progress-bar"
        role="img"
        aria-label={`Savings ${Math.round((sv.balance / sv.target) * 100)}% of the target`}
      >
        <span style={{ width: `${Math.min(100, (sv.balance / sv.target) * 100)}%` }} />
      </div>
      <p className="muted small">Saved {Math.round((sv.balance / sv.target) * 100)}% of the target so far.</p>
      {short ? (
        <div className="notice mortgage-warn" data-mortgage-short>
          <h3>{money0(sv.shortfall)} short of the target</h3>
          <p>
            At this deposit the savings reach {money0(sv.projected)}. To reach {money0(sv.target)} on{' '}
            {dateYear(sv.targetDate)} you would put in about <b>{money0(sv.depositNeeded)}</b> a month instead of{' '}
            {money0(sv.deposit)}. Otherwise {money0(sv.loanLeft)} stays a loan, at about {money0(sv.paymentAfter)}{' '}
            interest a month. Your outlook counts with that.
          </p>
        </div>
      ) : (
        <p className="good small" data-mortgage-ontrack>
          ✓ On track: on {dateYear(sv.targetDate)} the savings pay off{' '}
          {sv.loanLeft ? `${money0(sv.paysOff)} of the loan` : 'the loan'} and{' '}
          {sv.loanLeft ? `the payment drops to about ${money0(sv.paymentAfter)}` : 'the monthly payment stops'}. Your
          outlook counts with it.
        </p>
      )}
      {soon && (
        <div className="notice mortgage-warn" data-mortgage-warn>
          <h3>Your fixed rate ends {v.monthsToRateEnd <= 1 ? 'next month' : `in ${v.monthsToRateEnd} months`}.</h3>
          <p>
            At {pct(v.newRatePct)}
            {v.newRateIsExample
              ? ' (what a new 10-year fixed rate costs in this example)'
              : ' (the rate you expect)'}{' '}
            the interest changes and your payment would be about <b>{money0(v.newPayment)}</b>:{' '}
            <b>
              {v.change >= 0 ? '+' : '−'}
              {money0(Math.abs(v.change))}
            </b>{' '}
            a month. Ask your lender whether the savings rate changes with it.
          </p>
        </div>
      )}
      {s.product.simulation?.total > 0 && (
        <p className="small" data-sim-reason>
          You paid {money0(s.product.simulation.total)} extra to your lender. {s.product.simulation.reason}
        </p>
      )}
      {sv.taxView ? (
        <KewBlock k={sv.taxView} onEdit={onEdit} />
      ) : (
        <p className="muted small" data-kew-ask>
          Taken out before 2013? Then it is probably a KEW or SEW, and the payout can be tax-free.{' '}
          <button className="link" onClick={onEdit}>
            Add the tax facts
          </button>{' '}
          to see it.
        </p>
      )}
      <p className="muted small">
        Worked out from the facts you entered and the payment in your transactions: interest on the loan, the rest into
        the savings with monthly interest. Calculations, not advice: your lender's figures decide.
      </p>
      <div className="row">
        <button onClick={onEdit}>Change the figures</button>
        <button
          className="link"
          onClick={() => confirm('Forget the mortgage facts? It stays an ordinary recurring payment.') && onForget()}
        >
          Not a mortgage
        </button>
      </div>
    </section>
  );
}

function MortgageForm({ s, onDone, onBack }: { s: any; onDone: () => void; onBack: () => void }) {
  // A new mortgage starts from what was worked out when buying the home, when there is that.
  const f = s.product?.facts ?? s.fromPlan ?? {};
  const [balance, setBalance] = useState(asEuros(f.balance));
  const [rate, setRate] = useState(asPct(f.ratePct));
  const [until, setUntil] = useState(f.fixedUntil ?? '');
  const [home, setHome] = useState(asEuros(f.homeValue));
  const [newRate, setNewRate] = useState(asPct(f.newRatePct));
  const [type, setType] = useState<MType>(f.type ?? 'annuity');
  const [end, setEnd] = useState<string>(f.endDate ?? '');
  const sf = f.savings ?? {};
  const [sBalance, setSBalance] = useState(sf.balance != null ? String(Math.round(sf.balance / 100)) : '');
  const [sRate, setSRate] = useState(asPct(sf.ratePct));
  const [sTarget, setSTarget] = useState(asEuros(sf.target));
  const [sDate, setSDate] = useState(sf.targetDate ?? '');
  const tf = sf.tax ?? null;
  const [hasTax, setHasTax] = useState<boolean>(!!tf);
  const [tProduct, setTProduct] = useState<string>(tf?.product ?? 'kew');
  const [tStart, setTStart] = useState<string>(tf?.startedOn ?? '');
  const [tPartner, setTPartner] = useState<boolean>(tf?.partner ?? false);
  const [tPaid, setTPaid] = useState(asEuros(tf?.premiumsPaid));
  const [tUsed, setTUsed] = useState(asEuros(tf?.exemptionUsed));
  const [example, setExample] = useState<boolean>(!!s.product?.example);
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const fill = () => {
    const e = s.examples?.[type] ?? (type === 'savings' ? s.exampleSavings : s.example);
    setEnd(e.endDate ?? '');
    setBalance(asEuros(e.balance));
    setRate(asPct(e.ratePct));
    setUntil(e.fixedUntil);
    setHome(asEuros(e.homeValue));
    setNewRate('');
    setExample(true);
    setError(null);
    if (e.savings) {
      setSBalance(String(Math.round(e.savings.balance / 100)));
      setSRate(asPct(e.savings.ratePct));
      setSTarget(asEuros(e.savings.target));
      setSDate(e.savings.targetDate);
    }
    const et = e.savings?.tax;
    if (et) {
      setHasTax(true);
      setTProduct(et.product);
      setTStart(et.startedOn);
      setTPartner(et.partner);
      setTPaid(asEuros(et.premiumsPaid));
      setTUsed(asEuros(et.exemptionUsed));
    }
  };
  const mine = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    set(e.target.value);
    setExample(false);
    setError(null);
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const facts = {
      type,
      balance: euros(balance),
      ratePct: percent(rate),
      fixedUntil: until,
      homeValue: home.trim() ? euros(home) : null,
      newRatePct: newRate.trim() ? percent(newRate) : null,
      endDate: type === 'interest_only' && end ? end : null,
      savings:
        type === 'savings'
          ? {
              balance: sBalance.trim() ? euros(sBalance) : 0,
              ratePct: percent(sRate),
              target: euros(sTarget),
              targetDate: sDate,
              tax: hasTax
                ? {
                    product: tProduct,
                    startedOn: tStart,
                    partner: tPartner,
                    premiumsPaid: tPaid.trim() ? euros(tPaid) : null,
                    exemptionUsed: tUsed.trim() ? euros(tUsed) : 0,
                  }
                : null,
            }
          : null,
    };
    api(`/recurring/${s.id}/product`, { method: 'PUT', body: { kind: 'mortgage', facts, example } })
      .then(onDone)
      .catch((x) => setError({ text: x.message, field: x.field }));
  };
  const bad = (k: string) => (error?.field === k ? 'bad' : '');
  return (
    <form className="card mortgage-form" data-mortgage="form" onSubmit={save}>
      <h2>
        {type === 'annuity' || type === 'linear'
          ? 'Three facts from your mortgage papers'
          : 'The facts from your mortgage papers'}
      </h2>
      <p className="muted">
        Your lender's yearly statement has them. Only you see these; change them whenever new figures come.
      </p>
      {s.fromPlan && !s.product && (
        <p className="muted small" data-mortgage-plan-note>
          🏡 Filled in from <a href="#goals">what you worked out when buying your home</a>: what is left after the
          payments since then, the rate and how long it is fixed, and the price as the value of the home. Check it
          against your mortgage papers.
        </p>
      )}
      <fieldset className="mortgage-type" data-mortgage-kind>
        <legend>How is it repaid?</legend>
        {TYPES.map(([k, name, what]) => (
          <label key={k}>
            <input
              type="radio"
              name="mtype"
              value={k}
              checked={type === k}
              onChange={() => {
                setType(k);
                setError(null);
              }}
              data-mortgage-type-option={k}
            />{' '}
            <span>
              <b>{name}</b> <span className="muted small">{what}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="mortgage-fields">
        <label>
          {type === 'savings' || type === 'interest_only' ? 'The loan' : 'Still to repay'}
          <input
            className={bad('balance')}
            inputMode="decimal"
            placeholder="€ 376,000"
            value={balance}
            onChange={(e) => {
              setBalance(e.target.value);
              setExample(false);
            }}
            required
          />
        </label>
        <label>
          Interest rate
          <input
            className={bad('ratePct')}
            inputMode="decimal"
            placeholder="1.9 %"
            value={rate}
            onChange={(e) => {
              setRate(e.target.value);
              setExample(false);
            }}
            required
          />
        </label>
        <label>
          Rate fixed until
          <input
            className={bad('fixedUntil')}
            type="date"
            value={until}
            onChange={(e) => {
              setUntil(e.target.value);
              setExample(false);
            }}
            required
          />
        </label>
        <label>
          Home value <span className="muted small">(optional)</span>
          <input
            className={bad('homeValue')}
            inputMode="decimal"
            placeholder="WOZ value"
            value={home}
            onChange={(e) => setHome(e.target.value)}
          />
        </label>
        <label>
          Rate after that <span className="muted small">(optional)</span>
          <input
            className={bad('newRatePct')}
            inputMode="decimal"
            placeholder={`${asPct(s.exampleNewRate)} % if you leave it empty`}
            value={newRate}
            onChange={(e) => setNewRate(e.target.value)}
          />
        </label>
      </div>
      {type === 'interest_only' && (
        <div className="mortgage-fields" data-mortgage-end-field>
          <label>
            Repaid at once on <span className="muted small">(optional)</span>
            <input
              className={bad('endDate')}
              type="date"
              value={end}
              onChange={(e) => {
                setEnd(e.target.value);
                setExample(false);
                setError(null);
              }}
            />
          </label>
        </div>
      )}
      {type === 'savings' && (
        <>
          <h3>The blocked savings account</h3>
          <p className="muted small">
            The part of your payment above the interest goes in here. It earns interest and can't be touched; on the
            target date it pays off the loan.
          </p>
          <div className="mortgage-fields" data-mortgage-savings-fields>
            <label>
              Savings now
              <input
                className={bad('savings.balance')}
                inputMode="decimal"
                placeholder="€ 112,000"
                value={sBalance}
                onChange={mine(setSBalance)}
                required
              />
            </label>
            <label>
              Savings rate
              <input
                className={bad('savings.ratePct')}
                inputMode="decimal"
                placeholder="3.9 %"
                value={sRate}
                onChange={mine(setSRate)}
                required
              />
            </label>
            <label>
              Target amount
              <input
                className={bad('savings.target')}
                inputMode="decimal"
                placeholder="usually the loan"
                value={sTarget}
                onChange={mine(setSTarget)}
                required
              />
            </label>
            <label>
              Target date
              <input
                className={bad('savings.targetDate')}
                type="date"
                value={sDate}
                onChange={mine(setSDate)}
                required
              />
            </label>
          </div>
          <label className="inline" data-kew-toggle>
            <input
              type="checkbox"
              checked={hasTax}
              onChange={(e) => {
                setHasTax(e.target.checked);
                setExample(false);
                setError(null);
              }}
            />{' '}
            Taken out before 2013 as a KEW, SEW or BEW <span className="muted small">(for the tax at the payout)</span>
          </label>
          {hasTax && (
            <div className="mortgage-fields" data-kew-fields>
              <label>
                Kind
                <select
                  className={bad('savings.tax.product')}
                  value={tProduct}
                  onChange={(e) => {
                    setTProduct(e.target.value);
                    setExample(false);
                  }}
                >
                  <option value="kew">KEW · insurer</option>
                  <option value="sew">SEW · bank savings</option>
                  <option value="bew">BEW · investing</option>
                </select>
              </label>
              <label>
                Started on
                <input
                  className={bad('savings.tax.startedOn')}
                  type="date"
                  value={tStart}
                  onChange={mine(setTStart)}
                  required
                />
              </label>
              <label>
                Premiums paid so far <span className="muted small">(optional)</span>
                <input
                  className={bad('savings.tax.premiumsPaid')}
                  inputMode="decimal"
                  placeholder="on your yearly statement"
                  value={tPaid}
                  onChange={mine(setTPaid)}
                />
              </label>
              <label>
                Exemption used before <span className="muted small">(optional)</span>
                <input
                  className={bad('savings.tax.exemptionUsed')}
                  inputMode="decimal"
                  placeholder="€ 0"
                  value={tUsed}
                  onChange={mine(setTUsed)}
                />
              </label>
            </div>
          )}
          {hasTax && (
            <label className="inline" data-kew-partner>
              <input
                type="checkbox"
                checked={tPartner}
                onChange={(e) => {
                  setTPartner(e.target.checked);
                  setExample(false);
                }}
              />{' '}
              My partner and I are both beneficiaries <span className="muted small">(an exemption each)</span>
            </label>
          )}
        </>
      )}
      {(s.examples?.[type] ?? s.example) && (
        <p className="muted small">
          No papers at hand?{' '}
          <button type="button" className="link" data-mortgage-example onClick={fill}>
            Fill in example figures
          </button>{' '}
          that fit your payment of {money(s.amount)}.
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
