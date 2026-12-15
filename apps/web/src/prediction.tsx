import { Amount, CADENCE, Loading } from './pages';
import { day, dayLong, money, money0 } from './api';
import { useData } from './usedata';
import { MortgagePanel } from './mortgage';
import { InvestmentPanel } from './investment';
import { InsurancePanel } from './insurance';
import { LoanPanel } from './loan';
import { PatternDetails } from './details';
import { ProductPhoto } from './art';
import { locale, plural, rich, t } from './i18n';

const ordinal = (n: number) =>
  n % 10 === 1 && n !== 11
    ? t('{n}st', { n })
    : n % 10 === 2 && n !== 12
      ? t('{n}nd', { n })
      : n % 10 === 3 && n !== 13
        ? t('{n}rd', { n })
        : t('{n}th', { n });
const EVERY: Record<string, string> = {
  weekly: t('every week'),
  four_weekly: t('every four weeks'),
  monthly: t('every month'),
  quarterly: t('every quarter'),
  half_yearly: t('every half year'),
  yearly: t('every year'),
};
/** Why nothing is expected, by the state of the pattern. */
const NOT_EXPECTED: Record<string, string> = {
  active: t('Nothing is expected: this pattern is active.'),
  candidate: t('Nothing is expected: this pattern is candidate.'),
  ended: t('Nothing is expected: this pattern is ended.'),
  paused: t('Nothing is expected: this pattern is paused.'),
  rejected: t('Nothing is expected: this pattern is rejected.'),
};

/** How one pattern is predicted: the rule that was found, the next dates, and the transactions behind it. */
/** A date with its year: changes can be years ahead. */
const dateYear = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString(locale, {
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
  const used = s.transactions.filter((tx: any) => tx.usedForAmount);
  const order = s.bankOrder?.kind === 'payment_order' ? s.bankOrder : null;
  const before = s.dayRule === 'before';
  return (
    <>
      <p className="crumbs">
        <a className="link" href="#recurring">
          {t('‹ Recurring')}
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
            {s.manual
              ? t('a pattern you added yourself')
              : plural(s.occurrences, 'found in {n} transaction', 'found in {n} transactions')}
          </p>
        </div>
        <a className="button" href={`#transactions?series=${s.id}`}>
          {t('All its transactions')}
        </a>
      </div>
      {s.otherSide && (
        <p className="muted small" data-other-side>
          {out
            ? rich('Between your own accounts: it arrives on your <a>{account}</a>, and is predicted there too.', {
                a: (text) => (
                  <a className="link" href={`#recurring/${s.otherSide.id}`}>
                    {text}
                  </a>
                ),
                account: s.otherSide.account,
              })
            : rich('Between your own accounts: it comes from your <a>{account}</a>, and is predicted there too.', {
                a: (text) => (
                  <a className="link" href={`#recurring/${s.otherSide.id}`}>
                    {text}
                  </a>
                ),
                account: s.otherSide.account,
              })}
        </p>
      )}
      <PatternDetails key={`${s.purpose}|${s.endDate}`} s={s} reload={load} />
      {adding && (
        <p className="card notice small" data-adding={adding}>
          {adding === 'mortgage'
            ? rich('You are adding your mortgage to this payment. Not this one? <a>Pick another payment</a>', {
                a: (text) => <a href="#mortgage">{text}</a>,
              })
            : rich('You are adding your investment plan to this payment. Not this one? <a>Pick another payment</a>', {
                a: (text) => <a href="#investments">{text}</a>,
              })}
        </p>
      )}
      <MortgagePanel s={s} reload={reload} />
      <InvestmentPanel s={s} reload={reload} />
      <InsurancePanel s={s} reload={reload} />
      <LoanPanel s={s} reload={reload} />
      <BikeCard s={s} />
      <div className="grid2">
        <section className="card">
          <h2>{out ? t('Next payment') : t('Next income')}</h2>
          {next ? (
            <>
              <div className="hero small">{money(Math.abs(next.amount))}</div>
              <p>
                <b>{dayLong(next.date)}</b>
                {next.overdue && <span className="status warn"> {t('overdue')}</span>}
              </p>
              {next.nominal && (
                <p className="muted">
                  {before
                    ? t('It is meant for {date}, but that is {why}, so it is expected on the banking day before.', {
                        date: dayLong(next.nominal),
                        why: next.why,
                      })
                    : t('It is meant for {date}, but that is {why}, so it is expected on the next banking day.', {
                        date: dayLong(next.nominal),
                        why: next.why,
                      })}
                </p>
              )}
              {s.upcoming.length === 1 && s.endDate ? (
                <p className="muted" data-last-one>
                  {t('That is the last one.')}
                </p>
              ) : (
                <h3>{t('After that')}</h3>
              )}
              <table>
                <tbody>
                  {s.upcoming.slice(1).map((u: any) => (
                    <tr key={u.date}>
                      <td>
                        {dayLong(u.date)}
                        {u.nominal && (
                          <div className="muted small">
                            {t('moved from {date}: {why}', { date: day(u.nominal), why: u.why })}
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
                  <h3>{t('Changes ahead')}</h3>
                  <table data-changes>
                    <tbody>
                      {s.changes.map((c: any) => (
                        <tr key={c.from}>
                          <td>
                            <b>
                              {c.kind === 'premium'
                                ? t('The new premium')
                                : c.kind === 'balloon'
                                  ? t('The whole loan is due')
                                  : c.kind === 'payoff'
                                    ? c.note.includes('savings')
                                      ? c.amount === 0
                                        ? t('Paid off by the savings')
                                        : t('The savings pay out')
                                      : t('Paid off')
                                    : t('The fixed rate ends')}
                            </b>
                            <div className="muted small">
                              {t('from {date}: {note}', { date: dateYear(c.from), note: c.note })}
                            </div>
                          </td>
                          <td className="right nowrap">
                            <span className="muted small">
                              <s>{money(c.before)}</s>
                            </span>
                            <br />
                            <b>{c.amount === 0 ? t('nothing') : money(c.amount)}</b>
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
                ? t('Nothing more is expected: the last one was on {date}.', { date: day(s.endDate) })
                : (NOT_EXPECTED[s.status] ?? t('Nothing is expected: this pattern is {status}.', { status: s.status }))}
            </p>
          )}
        </section>
        <section className="card">
          <h2>{t('How this is predicted')}</h2>
          {order ? (
            <dl className="how" data-how-order>
              <div>
                <dt>{t('Source')}</dt>
                <dd>
                  {order.origin === 'app'
                    ? rich('A payment you scheduled under <a>Pay</a>.', {
                        a: (text) => (
                          <a className="link" href="#pay">
                            {text}
                          </a>
                        ),
                      })
                    : t('A payment order at your bank.')}{' '}
                  {t(
                    "It comes before what the app found in your transactions, so the dates and the amount below are the order's, and the payment is counted once.",
                  )}
                </dd>
              </div>
              <div>
                <dt>{t('Rhythm')}</dt>
                <dd>
                  {order.cadence
                    ? t('{cadence}, next on {date}.', {
                        cadence: CADENCE[order.cadence],
                        date: dayLong(order.nextDate),
                      })
                    : t('Once, on {date}.', { date: dayLong(order.nextDate) })}
                </dd>
              </div>
              <div>
                <dt>{t('Amount')}</dt>
                <dd>
                  <b>{money(order.amount)}</b>.
                </dd>
              </div>
              <div>
                <dt>{t('Last one')}</dt>
                <dd>
                  {order.endDate ? <b>{dateYear(order.endDate)}</b> : t('No end date: it goes on until you stop it.')}
                  {order.status === 'paused' && ' ' + t('Paused for now.')}
                  {order.status !== 'open' &&
                    order.status !== 'paused' &&
                    ' ' + (order.status === 'collected' ? t('It has ended.') : t('It has been cancelled.'))}
                </dd>
              </div>
            </dl>
          ) : s.manual ? (
            <p className="muted">
              {t('You entered the rhythm and the amount yourself, so there is nothing to derive.')}
            </p>
          ) : (
            <dl className="how">
              <div>
                <dt>{t('Rhythm')}</dt>
                <dd>
                  {t('{cadence}: the time between its transactions is {every} in a steady way.', {
                    cadence: CADENCE[s.cadence],
                    every: EVERY[s.cadence],
                  })}
                </dd>
              </div>
              <div>
                <dt>{t('Day')}</dt>
                <dd>
                  {s.dayOfMonth ? (
                    <>
                      {rich('Meant for the <b>{day}</b>.', { b: (text) => <b>{text}</b>, day: ordinal(s.dayOfMonth) })}{' '}
                      {s.dayRule === 'none'
                        ? t('It also arrives in weekends and on holidays, so the date does not move.')
                        : out
                          ? before
                            ? t('When that is a weekend or a bank holiday it is collected on the banking day before.')
                            : t('When that is a weekend or a bank holiday it is collected on the next banking day.')
                          : before
                            ? t('When that is a weekend or a bank holiday it arrives on the banking day before.')
                            : t('When that is a weekend or a bank holiday it arrives on the next banking day.')}
                    </>
                  ) : s.cadence === 'weekly' || s.cadence === 'four_weekly' ? (
                    t('Counted in weeks from the last transaction.')
                  ) : (
                    t('No fixed day: the usual day of the month of the last transactions is used.')
                  )}
                </dd>
              </div>
              <div>
                <dt>{t('Amount')}</dt>
                <dd>
                  {s.amountFrom > 1
                    ? rich('The middle of the last {n} amounts: <b>{amount}</b>.', {
                        b: (text) => <b>{text}</b>,
                        n: used.length,
                        amount: money(s.amount),
                      })
                    : rich('The last amount: <b>{amount}</b>.', {
                        b: (text) => <b>{text}</b>,
                        amount: money(s.amount),
                      })}
                  {s.min !== s.max &&
                    ' ' + t('Recently between {min} and {max}.', { min: money0(s.min), max: money0(s.max) })}
                </dd>
              </div>
              <div>
                <dt>{t('How sure')}</dt>
                <dd>
                  {s.confirmed
                    ? t('Confirmed by you.')
                    : s.seenTwice
                      ? t(
                          'Seen twice so far. A salary, a benefit, rent, an insurance or a subscription seldom stops, so two payments a month apart of nearly the same amount are enough to expect a third. If the third is more than 5 days late, the pattern stops without a warning about a missed payment.',
                        )
                      : t(
                          '{percent}%, from how regular the dates are, how often it was seen and how steady the amount is.',
                          { percent: Math.round(s.confidence * 100) },
                        )}
                </dd>
              </div>
            </dl>
          )}
        </section>
      </div>
      <section className="card">
        <h2>{t('The transactions behind it')}</h2>
        {!s.transactions.length ? (
          <p className="muted">{t('No transactions yet.')}</p>
        ) : (
          <table>
            <tbody>
              {s.transactions.map((tx: any) => (
                <tr
                  key={tx.id}
                  className="click"
                  onClick={() => {
                    location.hash = `#transactions/${tx.id}`;
                  }}
                >
                  <td>
                    <a className="plain" href={`#transactions/${tx.id}`}>
                      <b>{dayLong(tx.date)}</b>
                    </a>
                    {tx.moved && (
                      <span className="muted small">
                        {' '}
                        · {t('meant for {date}: {why}', { date: day(tx.nominal), why: tx.why })}
                      </span>
                    )}
                    {tx.offDay && <span className="muted small"> · {t('not on its usual day')}</span>}
                    <div className="muted small">{tx.description}</div>
                  </td>
                  <td className="right nowrap">
                    <Amount v={tx.amount} />
                    {tx.usedForAmount && (
                      <div>
                        <span className="tag">{t('sets the amount')}</span>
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
            {t('The latest {n} of {total}.', { n: s.transactions.length, total: s.occurrences })}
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
        <h2>{t('Your bike')}</h2>
        <p>
          {rich('{amount} {every} for {name}: <b>{year}</b> a year.', {
            b: (text) => <b>{text}</b>,
            amount: money(Math.abs(s.amount)),
            every: EVERY[s.cadence],
            name: s.name,
            year: money0(year),
          })}{' '}
          {t(
            'It already counts in your outlook and in free to spend, so there is nothing to put aside for it yourself.',
          )}
        </p>
      </div>
    </section>
  );
}
