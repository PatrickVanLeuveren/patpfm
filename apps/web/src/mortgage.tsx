import { useState } from 'react';
import { api, money, money0, monthYear } from './api';
import { locale, plural, rich, t } from './i18n';

/** "376,155", "376.155" and "376155" are all whole euros; only two digits at the end after a point or comma are cents. */
export const euros = (s: string) => {
  const v = s.replace(/[\s€]/g, ''),
    cents = /[.,]\d{2}$/.test(v) ? v.slice(-2) : '';
  return Number((cents ? v.slice(0, -3) : v).replace(/[.,]/g, '')) * 100 + Number(cents || 0);
};
const percent = (s: string) => Number(s.replace(/[\s%]/g, '').replace(',', '.'));
const asEuros = (cents?: number | null) => (cents ? String(Math.round(cents / 100)) : '');
const asPct = (p?: number | null) => (p == null ? '' : String(p));
const pct = (p: number) => `${p.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 2 })}%`;
/** A percentage as it was filled in, to show in a text. */
const shownPct = (p?: number | null) => (p == null ? '' : p.toLocaleString(locale, { maximumFractionDigits: 3 }));
/** "12 years 3 months": the years are always there. */
const yearsMonths = (years: number, months: number) =>
  `${plural(years, '{n} year', '{n} years')}${months ? ` ${plural(months, '{n} month', '{n} months')}` : ''}`;
/** A date with its year: these are months or years ahead. */
const dateYear = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

type MType = 'annuity' | 'linear' | 'interest_only' | 'savings';
/** The ways to repay, as the form offers them. */
const TYPES: [MType, string, string][] = [
  ['annuity', t('Annuity'), t('the same payment every month: less interest and more repayment over time')],
  ['linear', t('Linear'), t('the same repayment every month: the payment falls a little each month')],
  ['interest_only', t('Interest only'), t('nothing is repaid; there may be a date when the whole loan is due at once')],
  [
    'savings',
    t('Savings mortgage'),
    t('interest only, with a blocked savings account that pays it off on a target date'),
  ],
];
const TYPE_NAME: Record<MType, string> = {
  annuity: t('annuity'),
  linear: t('linear'),
  interest_only: t('interest only'),
  savings: t('savings mortgage'),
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
        {t('You said this is not a mortgage, so it stays an ordinary recurring payment.')}{' '}
        <button className="link" onClick={forget}>
          {t('Undo')}
        </button>
      </p>
    );
  if (s.suggest === 'mortgage')
    return (
      <section className="card mortgage-ask" data-mortgage="ask">
        <h2>{t('🏠 Is this your mortgage?')}</h2>
        <p>
          {t(
            'A monthly payment to a mortgage lender, {amount} each month. With three facts from your mortgage papers the app shows what is left to repay, and warns you before the payment changes when your fixed rate ends.',
            { amount: money(s.amount) },
          )}
        </p>
        {s.fromPlan && (
          <p className="small" data-mortgage-from-plan>
            {t(
              '🏡 What you worked out when buying your home is filled in: {balance} left at {rate}%. Check it against your papers.',
              { balance: money0(s.fromPlan.balance), rate: shownPct(s.fromPlan.ratePct) },
            )}
          </p>
        )}
        <div className="row">
          <button className="primary" onClick={() => setEditing(true)}>
            {t('Yes, add the facts')}
          </button>
          <button onClick={dismiss}>{t('It is not')}</button>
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
  const togo = <span className="muted small">{t('({time} to go)', { time: yearsMonths(years, months) })}</span>;
  const soon = v.newPayment != null && v.monthsToRateEnd <= 12;
  return (
    <section className="card mortgage" data-mortgage="card" data-mortgage-type={type}>
      <div className="card-head">
        <h2>
          {t('Your mortgage')} <span className="muted small">· {TYPE_NAME[type]}</span>
        </h2>
        <span>
          <a className="small all-parts" href="#mortgage">
            {t('All loan parts ›')}
          </a>
          <span className="tag">{s.product.example ? t('example figures') : t('from your own figures')}</span>
          {simOn && (
            <span className="tag sim-tag" data-sim-tag>
              {t('simulated')}
            </span>
          )}
        </span>
      </div>
      <table className="facts-table">
        <tbody>
          <tr>
            <td>{io ? t('The loan') : t('Still to repay')}</td>
            <td className="right">
              <b>{money0(balance)}</b>
              {simOn && (
                <div className="muted small">
                  {t('{filled} as you filled it in, minus {extra} paid extra', {
                    filled: money0(f.balance),
                    extra: money0(sim.total),
                  })}
                </div>
              )}
            </td>
          </tr>
          <tr>
            <td>{t('Of each payment')}</td>
            <td className="right">
              {io
                ? t('{interest} interest, nothing is repaid', { interest: money0(v.interest) })
                : t('{interest} interest, {repayment} repayment', {
                    interest: money0(v.interest),
                    repayment: money0(v.repayment),
                  })}
              {type === 'linear' && v.monthlyDrop > 0 && (
                <div className="muted small">
                  {t('the repayment stays the same; the payment falls by about {amount} a month', {
                    amount: money(v.monthlyDrop),
                  })}
                </div>
              )}
            </td>
          </tr>
          <tr>
            <td>{t('Rate')}</td>
            <td className="right">
              {t(v.rateEnded ? '{rate}, the fixed period ended on {date}' : '{rate}, fixed until {date}', {
                rate: pct(f.ratePct),
                date: dateYear(f.fixedUntil),
              })}
            </td>
          </tr>
          {io ? (
            <tr data-mortgage-end>
              <td>{t('Repaid')}</td>
              <td className="right">
                {io.endDate
                  ? rich('at once on <b>{date}</b> {togo}', {
                      b: (text) => <b>{text}</b>,
                      date: dateYear(io.endDate),
                      togo,
                    })
                  : t('no end date: the loan stays until you sell the home or arrange otherwise')}
              </td>
            </tr>
          ) : (
            <tr>
              <td>{t('Mortgage-free')}</td>
              <td className="right">
                {v.payoffDate ? (
                  <>
                    {monthYear(v.payoffDate)} {togo}
                  </>
                ) : (
                  t('never at this payment: it does not cover the interest')
                )}
              </td>
            </tr>
          )}
          {v.ltv != null && (
            <tr>
              <td>{t('Loan to value')}</td>
              <td className="right">
                <b>{shownPct(v.ltv)}%</b>{' '}
                <span className="muted small">
                  · {t('{amount} of the home is yours', { amount: money0(v.equity) })}
                </span>
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {soon && (
        <div className="notice mortgage-warn" data-mortgage-warn>
          <h3>
            {v.monthsToRateEnd <= 1
              ? t('Your fixed rate ends next month.')
              : t('Your fixed rate ends in {n} months.', { n: v.monthsToRateEnd })}
          </h3>
          <p>
            {rich(
              v.newRateIsExample
                ? 'At {rate} (what a new 10-year fixed rate costs in this example) your payment would be about <b>{payment}</b>: <b>{change}</b> a month. Your outlook counts with the new amount from {date}.'
                : 'At {rate} (the rate you expect) your payment would be about <b>{payment}</b>: <b>{change}</b> a month. Your outlook counts with the new amount from {date}.',
              {
                b: (text) => <b>{text}</b>,
                rate: pct(v.newRatePct),
                payment: money0(v.newPayment),
                change: `${v.change >= 0 ? '+' : '−'}${money0(Math.abs(v.change))}`,
                date: dateYear(f.fixedUntil),
              },
            )}
          </p>
        </div>
      )}
      {io?.endDate && (
        <div className={io.monthsToEnd <= 24 ? 'notice mortgage-warn' : 'mortgage-note'} data-mortgage-due>
          <h3>{t('{amount} due at once on {date}', { amount: money0(io.dueAtEnd), date: dateYear(io.endDate) })}</h3>
          <p>
            {rich(
              'An interest-only loan is not repaid along the way. To have the whole amount by then you would set aside about <b>{amount}</b> a month from now; otherwise arrange a new mortgage with your lender in time. Your outlook counts with the full amount in that month, and a nudge comes two years, one year and three months before.',
              { b: (text) => <b>{text}</b>, amount: money0(io.saveMonthly) },
            )}
          </p>
        </div>
      )}
      {v.rateEnded && (
        <div className="notice">
          <p>
            {t(
              'Your fixed period ended. Enter the rate your lender gave you, so the figures and the outlook stay right.',
            )}
          </p>
        </div>
      )}
      {sim?.total > 0 && <SimulateBlock id={s.id} sim={sim} type={type} onEdit={onEdit} reload={reload} />}
      <p className="muted small">
        {t(
          type === 'annuity'
            ? 'Worked out from the facts you entered and the payment in your transactions, as an annuity.'
            : type === 'linear'
              ? 'Worked out from the facts you entered and the payment in your transactions, as a linear mortgage.'
              : 'Worked out from the facts you entered and the payment in your transactions, as an interest-only loan.',
        )}{' '}
        {t("Calculations, not advice: your lender's offer decides.")}
      </p>
      <div className="row">
        <button onClick={onEdit}>{t('Change the figures')}</button>
        <button
          className="link"
          onClick={() => confirm(t('Forget the mortgage facts? It stays an ordinary recurring payment.')) && onForget()}
        >
          {t('Not a mortgage')}
        </button>
      </div>
    </section>
  );
}

const monthsText = (n: number | null) =>
  n == null
    ? t('never')
    : n === 0
      ? t('now')
      : `${Math.floor(n / 12) ? t('{n} yr', { n: Math.floor(n / 12) }) : ''}${n % 12 ? ` ${t('{n} mo', { n: n % 12 })}` : ''}`.trim();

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
        [t('Still to repay'), money0(b.balance), money0(a.balance), a.balance !== b.balance],
        [
          t('Each month'),
          money0(b.payment),
          a.payment === 0 ? t('nothing') : money0(a.payment),
          a.payment !== b.payment,
        ],
        [t('Of which interest'), money0(b.interest), money0(a.interest), a.interest !== b.interest],
        [
          type === 'interest_only' ? t('Payments to go') : t('Mortgage-free'),
          type === 'interest_only' ? monthsText(b.monthsLeft) : b.payoffDate ? monthYear(b.payoffDate) : t('never'),
          a.balance === 0
            ? t('paid off')
            : type === 'interest_only'
              ? monthsText(a.monthsLeft)
              : a.payoffDate
                ? monthYear(a.payoffDate)
                : t('never'),
          a.payoffDate !== b.payoffDate,
        ],
        [
          t('Interest still to pay'),
          b.interestLeft == null ? '—' : money0(b.interestLeft),
          a.interestLeft == null ? '—' : money0(a.interestLeft),
          b.interestLeft != null && a.interestLeft != null && a.interestLeft !== b.interestLeft,
        ],
      ]
    : [];
  const saved = a && b.interestLeft != null && a.interestLeft != null ? b.interestLeft - a.interestLeft : null;
  return (
    <div className="mortgage-sim" data-mortgage-sim data-on={String(!!sim.on)}>
      <h3>{t('Paid extra: {amount}', { amount: money0(sim.total) })}</h3>
      <p className="muted small">
        {plural(
          sim.extras.length,
          'A payment to your lender since you filled in the balance: {list}. The app only sends the order; your lender takes it off the balance once it is in.',
          '{n} payments to your lender since you filled in the balance: {list}. The app only sends the order; your lender takes it off the balance once it is in.',
          { list: sim.extras.map((e: any) => `${dateYear(e.date)} ${money0(e.amount)}`).join(', ') },
        )}
      </p>
      {!sim.possible ? (
        <p className="small" data-sim-reason>
          {sim.reason}
        </p>
      ) : (
        <>
          <label className="count-switch sim-switch">
            <span>{t('Show it as processed by your lender')}</span>
            <button
              className={`switch ${sim.on ? 'on' : ''}`}
              role="switch"
              aria-checked={!!sim.on}
              aria-label={t('Show the extra repayment as processed by your lender')}
              disabled={busy}
              onClick={() => save({ on: !sim.on })}
              data-sim-switch
            >
              <i />
            </button>
          </label>
          {sim.modeMatters && (
            <div className="sim-mode">
              <span className="muted small">{t('Your lender')}</span>
              <div className="seg" role="group" aria-label={t('What your lender does with it')}>
                <button
                  className={sim.mode === 'payment' ? 'on' : ''}
                  aria-pressed={sim.mode === 'payment'}
                  disabled={busy}
                  onClick={() => save({ on: sim.on, mode: 'payment' })}
                  data-sim-mode="payment"
                >
                  {t('lowers the payment')}
                </button>
                <button
                  className={sim.mode === 'term' ? 'on' : ''}
                  aria-pressed={sim.mode === 'term'}
                  disabled={busy}
                  onClick={() => save({ on: sim.on, mode: 'term' })}
                  data-sim-mode="term"
                >
                  {t('shortens the term')}
                </button>
              </div>
            </div>
          )}
          <table className="facts-table sim-table">
            <thead>
              <tr>
                <th></th>
                <th className="right">{t('as filled in')}</th>
                <th className="right">{t('processed')}</th>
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
              {t(
                sim.mode === 'term' && sim.modeMatters
                  ? '✓ About {amount} less interest in total, and done sooner.'
                  : '✓ About {amount} less interest in total.',
                { amount: money0(saved) },
              )}
            </p>
          )}
          <p className="muted small">
            {sim.on
              ? t('Simulated: the card and your outlook count with it from your next payment.')
              : t('Switch it on to see it on the card and in your outlook now.')}{' '}
            {rich('When your lender confirms the new balance, <a>fill it in</a>: the simulation then ends by itself.', {
              a: (text) => (
                <button className="link" onClick={onEdit}>
                  {text}
                </button>
              ),
            })}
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
        {t('Tax at the payout')} <span className="muted small">· {KEW_NAME[k.product]}</span>
      </h3>
      {!k.eligible ? (
        <p data-kew-verdict>
          {t(
            'This started in 2013 or later. Since 2013 no new KEW, SEW or BEW can be taken out, so the savings count in box 3 and there is no exemption at the payout.',
          )}
        </p>
      ) : k.taxFree ? (
        <p data-kew-verdict>
          {rich(
            k.partner
              ? '✓ <b>No income tax expected.</b> The payout of {payout} stays within your exemption of {available} (you and your partner each have one), as long as the conditions below hold.'
              : '✓ <b>No income tax expected.</b> The payout of {payout} stays within your exemption of {available}, as long as the conditions below hold.',
            { b: (text) => <b>{text}</b>, payout: money0(k.payout), available: money0(k.available) },
          )}
        </p>
      ) : k.taxable !== null ? (
        <p data-kew-verdict>
          {rich(
            'About <b>{taxable}</b> of accrued interest is above your exemption of {available} and is taxed in box 1, as income from your home. That is (payout − exemption) ÷ payout × interest: ({payout} − {available}) ÷ {payout} × {interest}.',
            {
              b: (text) => <b>{text}</b>,
              taxable: money0(k.taxable),
              available: money0(k.available),
              payout: money0(k.payout),
              interest: money0(k.interest),
            },
          )}
        </p>
      ) : (
        <p data-kew-verdict>
          {rich(
            'The payout of {payout} is more than your exemption of {available}. <a>Fill in the premiums paid</a> from your yearly statement to see the interest that is taxed.',
            {
              a: (text) => (
                <button className="link" onClick={onEdit}>
                  {text}
                </button>
              ),
              payout: money0(k.payout),
              available: money0(k.available),
            },
          )}
        </p>
      )}
      {k.eligible && (
        <p className="muted small">
          {t(
            k.exemptionKnown
              ? k.partner
                ? 'Exemption: {amount} for the two of you, once in a lifetime ({year}).'
                : 'Exemption: {amount} per person, once in a lifetime ({year}).'
              : k.partner
                ? 'Exemption: {amount} for the two of you, once in a lifetime, the 2026 amount: it rises with inflation, so in {year} it will be a little higher.'
                : 'Exemption: {amount} per person, once in a lifetime, the 2026 amount: it rises with inflation, so in {year} it will be a little higher.',
            { amount: money0(k.exemption), year: k.year },
          )}{' '}
          {t('It never covers more than the payout repays of the loan.')}
          {k.premiums !== null &&
            ` ${t('Premiums by then: {premiums}, so {interest} of the payout is interest.', {
              premiums: money0(k.premiums),
              interest: money0(k.interest),
            })}`}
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
        {t(
          "The rules of the Belastingdienst for 2026. The app works it out from your figures; it does not fill in your tax return and this is not tax advice. Your provider's statement at the payout gives the exact amounts.",
        )}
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
        <h2>{t('Your savings mortgage')}</h2>
        <span>
          <a className="small all-parts" href="#mortgage">
            {t('All loan parts ›')}
          </a>
          <span className="tag">{s.product.example ? t('example figures') : t('from your own figures')}</span>
        </span>
      </div>
      <table className="facts-table">
        <tbody>
          <tr>
            <td>{t('Loan, interest only')}</td>
            <td className="right">
              <b>{money0(f.balance)}</b>{' '}
              <span className="muted small">
                {t(v.rateEnded ? 'at {rate}, fixed period ended' : 'at {rate}, fixed until {date}', {
                  rate: pct(f.ratePct),
                  date: dateYear(f.fixedUntil),
                })}
              </span>
            </td>
          </tr>
          <tr>
            <td>{t('Of each payment')}</td>
            <td className="right">
              {t('{interest} interest, {deposit} into the savings', {
                interest: money0(v.interest),
                deposit: money0(sv.deposit),
              })}
            </td>
          </tr>
          <tr>
            <td>{t('Blocked savings')}</td>
            <td className="right">
              <b>{money0(sv.balance)}</b>{' '}
              <span className="muted small">
                {t('at {rate}, earning {amount} a month', { rate: pct(sv.ratePct), amount: money0(sv.earned) })}
              </span>
            </td>
          </tr>
          <tr>
            <td>{t('What it really costs')}</td>
            <td className="right">
              {rich('<b>{amount}</b> a month', { b: (text) => <b>{text}</b>, amount: money0(sv.netCost) })}{' '}
              <span className="muted small">{t('(interest paid minus interest earned)')}</span>
            </td>
          </tr>
          <tr>
            <td>{t('On {date}', { date: dateYear(sv.targetDate) })}</td>
            <td className="right">
              {rich('expected <b>{projected}</b> of the {target} target', {
                b: (text) => <b>{text}</b>,
                projected: money0(sv.projected),
                target: money0(sv.target),
              })}{' '}
              <span className="muted small">{t('({time} to go)', { time: yearsMonths(years, months) })}</span>
            </td>
          </tr>
          <tr>
            <td>{t('Mortgage-free')}</td>
            <td className="right">
              {sv.loanLeft === 0 ? (
                <>
                  {monthYear(sv.targetDate)} <span className="muted small">{t('the savings pay off the loan')}</span>
                </>
              ) : (
                t('not yet: {amount} stays a loan', { amount: money0(sv.loanLeft) })
              )}
            </td>
          </tr>
          <tr data-payout>
            <td>{t('After the payout')}</td>
            <td className="right">
              {rich(
                sv.paymentAfter === 0 ? 'from {month}: <b>nothing to pay</b>' : 'from {month}: <b>{amount} a month</b>',
                {
                  b: (text) => <b>{text}</b>,
                  month: monthYear(sv.payoutFrom),
                  amount: money0(sv.paymentAfter),
                },
              )}
              <div className="muted small">
                {sv.loanLeft === 0
                  ? t('the {deposit} deposit and the {interest} interest stop: {less} a month less', {
                      deposit: money0(sv.depositStops),
                      interest: money0(sv.interestBefore),
                      less: money0(sv.paymentBefore - sv.paymentAfter),
                    })
                  : t('the {deposit} deposit stops, the interest drops by {drop}: {less} a month less', {
                      deposit: money0(sv.depositStops),
                      drop: money0(sv.interestStops),
                      less: money0(sv.paymentBefore - sv.paymentAfter),
                    })}
              </div>
            </td>
          </tr>
          {v.ltv != null && (
            <tr>
              <td>{t('Loan to value')}</td>
              <td className="right">
                <b>{shownPct(v.ltv)}%</b>{' '}
                <span className="muted small">
                  · {t('loan minus savings')} · {t('{amount} of the home is yours', { amount: money0(v.equity) })}
                </span>
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <div
        className="progress-bar"
        role="img"
        aria-label={t('Savings {share}% of the target', { share: Math.round((sv.balance / sv.target) * 100) })}
      >
        <span style={{ width: `${Math.min(100, (sv.balance / sv.target) * 100)}%` }} />
      </div>
      <p className="muted small">
        {t('Saved {share}% of the target so far.', { share: Math.round((sv.balance / sv.target) * 100) })}
      </p>
      {short ? (
        <div className="notice mortgage-warn" data-mortgage-short>
          <h3>{t('{amount} short of the target', { amount: money0(sv.shortfall) })}</h3>
          <p>
            {rich(
              'At this deposit the savings reach {projected}. To reach {target} on {date} you would put in about <b>{needed}</b> a month instead of {deposit}. Otherwise {left} stays a loan, at about {interest} interest a month. Your outlook counts with that.',
              {
                b: (text) => <b>{text}</b>,
                projected: money0(sv.projected),
                target: money0(sv.target),
                date: dateYear(sv.targetDate),
                needed: money0(sv.depositNeeded),
                deposit: money0(sv.deposit),
                left: money0(sv.loanLeft),
                interest: money0(sv.paymentAfter),
              },
            )}
          </p>
        </div>
      ) : (
        <p className="good small" data-mortgage-ontrack>
          {sv.loanLeft
            ? t(
                '✓ On track: on {date} the savings pay off {paysOff} of the loan and the payment drops to about {payment}. Your outlook counts with it.',
                {
                  date: dateYear(sv.targetDate),
                  paysOff: money0(sv.paysOff),
                  payment: money0(sv.paymentAfter),
                },
              )
            : t(
                '✓ On track: on {date} the savings pay off the loan and the monthly payment stops. Your outlook counts with it.',
                { date: dateYear(sv.targetDate) },
              )}
        </p>
      )}
      {soon && (
        <div className="notice mortgage-warn" data-mortgage-warn>
          <h3>
            {v.monthsToRateEnd <= 1
              ? t('Your fixed rate ends next month.')
              : t('Your fixed rate ends in {n} months.', { n: v.monthsToRateEnd })}
          </h3>
          <p>
            {rich(
              v.newRateIsExample
                ? 'At {rate} (what a new 10-year fixed rate costs in this example) the interest changes and your payment would be about <b>{payment}</b>: <b>{change}</b> a month. Ask your lender whether the savings rate changes with it.'
                : 'At {rate} (the rate you expect) the interest changes and your payment would be about <b>{payment}</b>: <b>{change}</b> a month. Ask your lender whether the savings rate changes with it.',
              {
                b: (text) => <b>{text}</b>,
                rate: pct(v.newRatePct),
                payment: money0(v.newPayment),
                change: `${v.change >= 0 ? '+' : '−'}${money0(Math.abs(v.change))}`,
              },
            )}
          </p>
        </div>
      )}
      {s.product.simulation?.total > 0 && (
        <p className="small" data-sim-reason>
          {t('You paid {amount} extra to your lender.', { amount: money0(s.product.simulation.total) })}{' '}
          {s.product.simulation.reason}
        </p>
      )}
      {sv.taxView ? (
        <KewBlock k={sv.taxView} onEdit={onEdit} />
      ) : (
        <p className="muted small" data-kew-ask>
          {rich(
            'Taken out before 2013? Then it is probably a KEW or SEW, and the payout can be tax-free. <a>Add the tax facts</a> to see it.',
            {
              a: (text) => (
                <button className="link" onClick={onEdit}>
                  {text}
                </button>
              ),
            },
          )}
        </p>
      )}
      <p className="muted small">
        {t(
          "Worked out from the facts you entered and the payment in your transactions: interest on the loan, the rest into the savings with monthly interest. Calculations, not advice: your lender's figures decide.",
        )}
      </p>
      <div className="row">
        <button onClick={onEdit}>{t('Change the figures')}</button>
        <button
          className="link"
          onClick={() => confirm(t('Forget the mortgage facts? It stays an ordinary recurring payment.')) && onForget()}
        >
          {t('Not a mortgage')}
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
          ? t('Three facts from your mortgage papers')
          : t('The facts from your mortgage papers')}
      </h2>
      <p className="muted">
        {t("Your lender's yearly statement has them. Only you see these; change them whenever new figures come.")}
      </p>
      {s.fromPlan && !s.product && (
        <p className="muted small" data-mortgage-plan-note>
          {rich(
            '🏡 Filled in from <a>what you worked out when buying your home</a>: what is left after the payments since then, the rate and how long it is fixed, and the price as the value of the home. Check it against your mortgage papers.',
            { a: (text) => <a href="#goals">{text}</a> },
          )}
        </p>
      )}
      <fieldset className="mortgage-type" data-mortgage-kind>
        <legend>{t('How is it repaid?')}</legend>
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
          {type === 'savings' || type === 'interest_only' ? t('The loan') : t('Still to repay')}
          <input
            className={bad('balance')}
            inputMode="decimal"
            placeholder={money0(37600000)}
            value={balance}
            onChange={(e) => {
              setBalance(e.target.value);
              setExample(false);
            }}
            required
          />
        </label>
        <label>
          {t('Interest rate')}
          <input
            className={bad('ratePct')}
            inputMode="decimal"
            placeholder={`${shownPct(1.9)} %`}
            value={rate}
            onChange={(e) => {
              setRate(e.target.value);
              setExample(false);
            }}
            required
          />
        </label>
        <label>
          {t('Rate fixed until')}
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
          {t('Home value')} <span className="muted small">{t('(optional)')}</span>
          <input
            className={bad('homeValue')}
            inputMode="decimal"
            placeholder={t('WOZ value')}
            value={home}
            onChange={(e) => setHome(e.target.value)}
          />
        </label>
        <label>
          {t('Rate after that')} <span className="muted small">{t('(optional)')}</span>
          <input
            className={bad('newRatePct')}
            inputMode="decimal"
            placeholder={t('{rate} % if you leave it empty', { rate: shownPct(s.exampleNewRate) })}
            value={newRate}
            onChange={(e) => setNewRate(e.target.value)}
          />
        </label>
      </div>
      {type === 'interest_only' && (
        <div className="mortgage-fields" data-mortgage-end-field>
          <label>
            {t('Repaid at once on')} <span className="muted small">{t('(optional)')}</span>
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
          <h3>{t('The blocked savings account')}</h3>
          <p className="muted small">
            {t(
              "The part of your payment above the interest goes in here. It earns interest and can't be touched; on the target date it pays off the loan.",
            )}
          </p>
          <div className="mortgage-fields" data-mortgage-savings-fields>
            <label>
              {t('Savings now')}
              <input
                className={bad('savings.balance')}
                inputMode="decimal"
                placeholder={money0(11200000)}
                value={sBalance}
                onChange={mine(setSBalance)}
                required
              />
            </label>
            <label>
              {t('Savings rate')}
              <input
                className={bad('savings.ratePct')}
                inputMode="decimal"
                placeholder={`${shownPct(3.9)} %`}
                value={sRate}
                onChange={mine(setSRate)}
                required
              />
            </label>
            <label>
              {t('Target amount')}
              <input
                className={bad('savings.target')}
                inputMode="decimal"
                placeholder={t('usually the loan')}
                value={sTarget}
                onChange={mine(setSTarget)}
                required
              />
            </label>
            <label>
              {t('Target date')}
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
            {t('Taken out before 2013 as a KEW, SEW or BEW')}{' '}
            <span className="muted small">{t('(for the tax at the payout)')}</span>
          </label>
          {hasTax && (
            <div className="mortgage-fields" data-kew-fields>
              <label>
                {t('Kind')}
                <select
                  className={bad('savings.tax.product')}
                  value={tProduct}
                  onChange={(e) => {
                    setTProduct(e.target.value);
                    setExample(false);
                  }}
                >
                  <option value="kew">{t('KEW · insurer')}</option>
                  <option value="sew">{t('SEW · bank savings')}</option>
                  <option value="bew">{t('BEW · investing')}</option>
                </select>
              </label>
              <label>
                {t('Started on')}
                <input
                  className={bad('savings.tax.startedOn')}
                  type="date"
                  value={tStart}
                  onChange={mine(setTStart)}
                  required
                />
              </label>
              <label>
                {t('Premiums paid so far')} <span className="muted small">{t('(optional)')}</span>
                <input
                  className={bad('savings.tax.premiumsPaid')}
                  inputMode="decimal"
                  placeholder={t('on your yearly statement')}
                  value={tPaid}
                  onChange={mine(setTPaid)}
                />
              </label>
              <label>
                {t('Exemption used before')} <span className="muted small">{t('(optional)')}</span>
                <input
                  className={bad('savings.tax.exemptionUsed')}
                  inputMode="decimal"
                  placeholder={money0(0)}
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
              {t('My partner and I are both beneficiaries')}{' '}
              <span className="muted small">{t('(an exemption each)')}</span>
            </label>
          )}
        </>
      )}
      {(s.examples?.[type] ?? s.example) && (
        <p className="muted small">
          {rich('No papers at hand? <a>Fill in example figures</a> that fit your payment of {amount}.', {
            a: (text) => (
              <button type="button" className="link" data-mortgage-example onClick={fill}>
                {text}
              </button>
            ),
            amount: money(s.amount),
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
