import { Amount, CADENCE, Loading } from './pages';
import { day, dayLong, money, money0 } from './api';
import { useData } from './usedata';
import { MortgagePanel } from './mortgage';
import { InvestmentPanel } from './investment';
import { InsurancePanel } from './insurance';
import { LoanPanel } from './loan';
import { PatternDetails } from './details';
import { ProductPhoto } from './art';

const ordinal = (n: number) =>
  `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
const EVERY: Record<string, string> = {
  weekly: 'every week',
  four_weekly: 'every four weeks',
  monthly: 'every month',
  quarterly: 'every quarter',
  half_yearly: 'every half year',
  yearly: 'every year',
};

/** How one pattern is predicted: the rule that was found, the next dates, and the transactions behind it. */
/** A date with its year: changes can be years ahead. */
const dateYear = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

export function Prediction({ id }: { id: string }) {
  // Opened to add a mortgage, an investment plan or an insurance to this payment (#recurring/<id>?as=mortgage).
  const as = new URLSearchParams(location.hash.split('?')[1] ?? '').get('as');
  const adding = as === 'mortgage' || as === 'investment' || as === 'insurance' ? as : null;
  const { data: s, error, reload: load } = useData<any>(`/recurring/${id}/prediction${adding ? `?as=${adding}` : ''}`);
  // A product added, changed or forgotten: the menu follows. After an answer, the page is the payment's own again.
  const reload = () => {
    window.dispatchEvent(new Event('products-changed'));
    if (adding) location.hash = `#recurring/${id}`;
    else load();
  };
  if (!s) return <Loading error={error} />;
  const out = s.direction === 'out';
  const next = s.upcoming[0];
  const used = s.transactions.filter((t: any) => t.usedForAmount);
  const order = s.bankOrder?.kind === 'payment_order' ? s.bankOrder : null;
  const moves = s.dayRule === 'before' ? 'the banking day before' : 'the next banking day';
  return (
    <>
      <p className="crumbs">
        <a className="link" href="#recurring">
          ‹ Recurring
        </a>
      </p>
      <div className="page-head">
        <div>
          <h1>
            <span className="ava inline">{s.icon}</span>
            {s.name}
            {s.purpose && <span className="tag purpose">{s.purpose}</span>}
          </h1>
          <p className="muted">
            {s.category} · {s.account} ·{' '}
            {s.manual ? 'a pattern you added yourself' : `found in ${s.occurrences} transactions`}
          </p>
        </div>
        <a className="button" href={`#transactions?series=${s.id}`}>
          All its transactions
        </a>
      </div>
      {s.otherSide && (
        <p className="muted small" data-other-side>
          Between your own accounts: {out ? 'it arrives on' : 'it comes from'} your{' '}
          <a className="link" href={`#recurring/${s.otherSide.id}`}>
            {s.otherSide.account}
          </a>
          , and is predicted there too.
        </p>
      )}
      <PatternDetails key={`${s.purpose}|${s.endDate}`} s={s} reload={load} />
      {adding && (
        <p className="card notice small" data-adding={adding}>
          You are adding your {adding === 'mortgage' ? 'mortgage' : 'investment plan'} to this payment. Not this one?{' '}
          <a href={adding === 'mortgage' ? '#mortgage' : '#investments'}>Pick another payment</a>
        </p>
      )}
      <MortgagePanel s={s} reload={reload} />
      <InvestmentPanel s={s} reload={reload} />
      <InsurancePanel s={s} reload={reload} />
      <LoanPanel s={s} reload={reload} />
      <BikeCard s={s} />
      <div className="grid2">
        <section className="card">
          <h2>{out ? 'Next payment' : 'Next income'}</h2>
          {next ? (
            <>
              <div className="hero small">{money(Math.abs(next.amount))}</div>
              <p>
                <b>{dayLong(next.date)}</b>
                {next.overdue && <span className="status warn"> overdue</span>}
              </p>
              {next.nominal && (
                <p className="muted">
                  It is meant for {dayLong(next.nominal)}, but that is {next.why}, so it is expected on {moves}.
                </p>
              )}
              {s.upcoming.length === 1 && s.endDate ? (
                <p className="muted" data-last-one>
                  That is the last one.
                </p>
              ) : (
                <h3>After that</h3>
              )}
              <table>
                <tbody>
                  {s.upcoming.slice(1).map((u: any) => (
                    <tr key={u.date}>
                      <td>
                        {dayLong(u.date)}
                        {u.nominal && (
                          <div className="muted small">
                            moved from {day(u.nominal)}: {u.why}
                          </div>
                        )}
                        {u.note && <div className="muted small">{u.note}</div>}
                      </td>
                      <td className="right">
                        <Amount v={u.amount} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {s.changes?.length > 0 && (
                <>
                  <h3>Changes ahead</h3>
                  <table data-changes>
                    <tbody>
                      {s.changes.map((c: any) => (
                        <tr key={c.from}>
                          <td>
                            <b>
                              {c.kind === 'premium'
                                ? 'The new premium'
                                : c.kind === 'balloon'
                                  ? 'The whole loan is due'
                                  : c.kind === 'payoff'
                                    ? c.note.includes('savings')
                                      ? c.amount === 0
                                        ? 'Paid off by the savings'
                                        : 'The savings pay out'
                                      : 'Paid off'
                                    : 'The fixed rate ends'}
                            </b>
                            <div className="muted small">
                              from {dateYear(c.from)}: {c.note}
                            </div>
                          </td>
                          <td className="right nowrap">
                            <span className="muted small">
                              <s>{money(c.before)}</s>
                            </span>
                            <br />
                            <b>{c.amount === 0 ? 'nothing' : money(c.amount)}</b>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </>
          ) : (
            <p className="muted">
              {s.endDate && s.status === 'active'
                ? `Nothing more is expected: the last one was on ${day(s.endDate)}.`
                : `Nothing is expected: this pattern is ${s.status}.`}
            </p>
          )}
        </section>
        <section className="card">
          <h2>How this is predicted</h2>
          {order ? (
            <dl className="how" data-how-order>
              <div>
                <dt>Source</dt>
                <dd>
                  {order.origin === 'app' ? (
                    <>
                      A payment you scheduled under{' '}
                      <a className="link" href="#pay">
                        Pay
                      </a>
                      .
                    </>
                  ) : (
                    'A payment order at your bank.'
                  )}{' '}
                  It comes before what the app found in your transactions, so the dates and the amount below are the
                  order's, and the payment is counted once.
                </dd>
              </div>
              <div>
                <dt>Rhythm</dt>
                <dd>
                  {order.cadence
                    ? `${CADENCE[order.cadence]}, next on ${dayLong(order.nextDate)}`
                    : `Once, on ${dayLong(order.nextDate)}`}
                  .
                </dd>
              </div>
              <div>
                <dt>Amount</dt>
                <dd>
                  <b>{money(order.amount)}</b>.
                </dd>
              </div>
              <div>
                <dt>Last one</dt>
                <dd>
                  {order.endDate ? <b>{dateYear(order.endDate)}</b> : 'No end date: it goes on until you stop it.'}
                  {order.status === 'paused' && ' Paused for now.'}
                  {order.status !== 'open' &&
                    order.status !== 'paused' &&
                    ` It has ${order.status === 'collected' ? 'ended' : 'been cancelled'}.`}
                </dd>
              </div>
            </dl>
          ) : s.manual ? (
            <p className="muted">You entered the rhythm and the amount yourself, so there is nothing to derive.</p>
          ) : (
            <dl className="how">
              <div>
                <dt>Rhythm</dt>
                <dd>
                  {CADENCE[s.cadence]}: the time between its transactions is {EVERY[s.cadence]} in a steady way.
                </dd>
              </div>
              <div>
                <dt>Day</dt>
                <dd>
                  {s.dayOfMonth ? (
                    <>
                      Meant for the <b>{ordinal(s.dayOfMonth)}</b>.{' '}
                      {s.dayRule === 'none'
                        ? 'It also arrives in weekends and on holidays, so the date does not move.'
                        : `When that is a weekend or a bank holiday it ${out ? 'is collected on' : 'arrives on'} ${moves}.`}
                    </>
                  ) : s.cadence === 'weekly' || s.cadence === 'four_weekly' ? (
                    'Counted in weeks from the last transaction.'
                  ) : (
                    'No fixed day: the usual day of the month of the last transactions is used.'
                  )}
                </dd>
              </div>
              <div>
                <dt>Amount</dt>
                <dd>
                  {s.amountFrom > 1 ? `The middle of the last ${used.length} amounts` : 'The last amount'}:{' '}
                  <b>{money(s.amount)}</b>.
                  {s.min !== s.max && ` Recently between ${money0(s.min)} and ${money0(s.max)}.`}
                </dd>
              </div>
              <div>
                <dt>How sure</dt>
                <dd>
                  {s.confirmed
                    ? 'Confirmed by you.'
                    : s.seenTwice
                      ? 'Seen twice so far. A salary, a benefit, rent, an insurance or a subscription seldom stops, so two payments a month apart of nearly the same amount are enough to expect a third. If the third is more than 5 days late, the pattern stops without a warning about a missed payment.'
                      : `${Math.round(s.confidence * 100)}%, from how regular the dates are, how often it was seen and how steady the amount is.`}
                </dd>
              </div>
            </dl>
          )}
        </section>
      </div>
      <section className="card">
        <h2>The transactions behind it</h2>
        {!s.transactions.length ? (
          <p className="muted">No transactions yet.</p>
        ) : (
          <table>
            <tbody>
              {s.transactions.map((t: any) => (
                <tr
                  key={t.id}
                  className="click"
                  onClick={() => {
                    location.hash = `#transactions/${t.id}`;
                  }}
                >
                  <td>
                    <a className="plain" href={`#transactions/${t.id}`}>
                      <b>{dayLong(t.date)}</b>
                    </a>
                    {t.moved && (
                      <span className="muted small">
                        {' '}
                        · meant for {day(t.nominal)}: {t.why}
                      </span>
                    )}
                    {t.offDay && <span className="muted small"> · not on its usual day</span>}
                    <div className="muted small">{t.description}</div>
                  </td>
                  <td className="right nowrap">
                    <Amount v={t.amount} />
                    {t.usedForAmount && (
                      <div>
                        <span className="tag">sets the amount</span>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {s.occurrences > s.transactions.length && (
          <p className="muted small">
            The latest {s.transactions.length} of {s.occurrences}.
          </p>
        )}
      </section>
    </>
  );
}

const PER_YEAR: Record<string, number> = {
  weekly: 52,
  four_weekly: 13,
  monthly: 12,
  quarterly: 4,
  half_yearly: 2,
  yearly: 1,
};

/** A payment for a bike, such as a bike plan: what it costs in a year, and that it is already taken care of. */
function BikeCard({ s }: { s: any }) {
  const perYear = PER_YEAR[s.cadence];
  if (
    s.direction !== 'out' ||
    s.status !== 'active' ||
    !perYear ||
    !s.amount ||
    !String(s.categoryPath ?? '').startsWith('transport.bike')
  )
    return null;
  const year = Math.abs(s.amount) * perYear;
  return (
    <section className="card with-photo" data-bike>
      <ProductPhoto name="bike" />
      <div>
        <h2>Your bike</h2>
        <p>
          {money(Math.abs(s.amount))} {EVERY[s.cadence]} for {s.name}: <b>{money0(year)}</b> a year. It already counts
          in your outlook and in free to spend, so there is nothing to put aside for it yourself.
        </p>
      </div>
    </section>
  );
}
