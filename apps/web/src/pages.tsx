import { Term } from './term';
import { Budgets } from './budgets';
import { InsuranceSummary } from './insurance';
import { AffordCheck } from './afford';
import { AllowancesCard } from './allowances';
import { IncomeRhythmCard, NextStepCard } from './nextstep';
import { LoanSummary } from './loan';
import { useEffect, useMemo, useState } from 'react';
import { api, categoryChoices, change, day, dayLong, iso, money, money0, month, monthYear, todayIs } from './api';
const dayYear = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
import { Bars, Line, Ranked, TrendLine } from './charts';
import { useData } from './usedata';
import { locale, plural, rich, t } from './i18n';
import { NudgeList } from './nudges';
import { Empty, Moments } from './art';
import { CoverHome } from './cover';
import { InlineMoney } from './inline';
import { MonthStart } from './monthstart';
import { PerDay, Steps, Swipe } from './ftsviews';
import { Measures, Tiles } from './widgets';
import { AccountList, accountName } from './accounts';
import { TagChips, TxTable } from './tx';
import { Logo, Seasonal } from './merchant';
import { YearAhead } from './yearahead';
import { TripsCard } from './trips';
import { ReviewCard } from './review';
import { CADENCE } from './cadence';
import { Subscriptions } from './subscriptions';
import { SharedCard } from './sharedview';
import { ComingUp } from './comingup';
import { Arranged } from './layout';

export { CADENCE };
const CAUSE: Record<string, string> = {
  initial: t('First calculation'),
  transaction: t('Transactions received'),
  recurring_detected: t('New recurring pattern detected'),
  forecast_missed: t('Expected payment did not arrive'),
  day_passed: t('A day passed'),
  settings: t('You changed a setting'),
};

const SOURCE_TAG: Record<string, string> = {
  direct_debit: t('announced'),
  payment_order: t('scheduled'),
  one_off: t('planned'),
  payment_request: t('owed to you'),
  request_in: t('asked of you'),
};
export const Loading = ({ error }: { error?: string }) => (
  <p className={error ? 'error' : 'muted'}>{error ?? t('Loading…')}</p>
);
export const Amount = ({ v }: { v: number }) => (
  <span className={`num ${v > 0 ? 'pos' : ''}`}>
    {v > 0 ? '+' : ''}
    {money(v)}
  </span>
);
function Delta({ now, before, moreIsBad = true }: { now: number; before: number; moreIsBad?: boolean }) {
  const c = change(now, before);
  if (!c) return <span className="muted">{t('new')}</span>;
  return (
    <span className={`delta ${c.up === moreIsBad ? 'bad' : 'good'}`}>
      {c.up ? '▲' : '▼'} {c.text.replace(/^[+-]/, '')}
    </span>
  );
}

/** An expected item that belongs to a pattern, also when a payment order at the bank stands in for it. */
const toPattern = (i: any) => !!i.seriesId && i.origin !== 'app';

function Items({ items, empty }: { items: any[]; empty: string }) {
  if (!items.length) return empty ? <Empty art="outlook">{empty}</Empty> : null;
  return (
    <table>
      <tbody>
        {items.map((i) => (
          <tr
            key={i.id}
            className={
              toPattern(i) || i.origin === 'app' || i.source === 'payment_request' || i.source === 'request_in'
                ? 'click'
                : ''
            }
            title={
              toPattern(i)
                ? t('Show how this is predicted')
                : i.origin === 'app'
                  ? t('Scheduled by you: pause, change or cancel it under Pay')
                  : i.source === 'payment_request'
                    ? t('Your share of a split payment: remind or settle it under Pay → Owed to you')
                    : i.source === 'request_in'
                      ? t('Someone asked you to pay this back: pay or settle it under Pay → Asked of you')
                      : undefined
            }
            onClick={() => {
              if (toPattern(i)) location.hash = `#recurring/${i.seriesId}`;
              else if (i.origin === 'app' || i.source === 'payment_request' || i.source === 'request_in')
                location.hash = '#pay';
            }}
          >
            <td className="ava-cell">
              <span className="ava">{i.icon}</span>
            </td>
            <td>
              {toPattern(i) ? (
                <a className="plain" href={`#recurring/${i.seriesId}`}>
                  <b>{i.name}</b>
                </a>
              ) : (
                <b>{i.name}</b>
              )}
              {i.purpose && <span className="tag purpose">{i.purpose}</span>}
              {i.origin === 'app' ? (
                <span className="tag">{t('scheduled by you')}</span>
              ) : (
                SOURCE_TAG[i.source] && <span className="tag">{SOURCE_TAG[i.source]}</span>
              )}{' '}
              <span className="muted small nowrap">· {dayLong(i.date)}</span>
              <div className="muted small">
                {i.category}
                {i.source === 'recurring' ? ` · ${CADENCE[i.cadence]}` : ''}
                {i.source === 'recurring' && i.seenTwice ? ` · ${t('seen twice so far')}` : ''}
                {i.min !== i.max ? ` · ${t('usually {min}–{max}', { min: money0(i.min), max: money0(i.max) })}` : ''}
                {i.nominal ? ` · ${t('moved from {date} ({why})', { date: day(i.nominal), why: i.why })}` : ''}
                {i.note ? ` · ${i.note}` : ''}
                {i.between ? (
                  <span data-between>
                    {' '}
                    · {i.between.from} → {i.between.to}
                  </span>
                ) : (
                  ''
                )}
              </div>
            </td>
            <td className="right">
              <Amount v={i.amount} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Missed({ items }: { items: any[] }) {
  if (!items.length) return null;
  return (
    <div className="card notice">
      <h3>{t("👀 Heads up: this didn't come in")}</h3>
      {items.map((i) => (
        <p key={i.id}>
          {rich(
            '<b>{name}</b> of {amount} was expected on {date} and has not arrived. It no longer counts in your outlook. If you cancelled it, pause it under <a>Recurring</a>.',
            {
              b: (text) => <b>{text}</b>,
              a: (text) => <a href="#recurring">{text}</a>,
              name: i.name,
              amount: money(Math.abs(i.amount)),
              date: day(i.date),
            },
          )}
        </p>
      ))}
    </div>
  );
}

export function Home() {
  const { data, error, reload } = useData<any>('/home');
  const [rev, setRev] = useState(0); // the cards that follow a preference are loaded again after a change
  const [counting, setCounting] = useState<{ id?: string; error?: string; note?: string }>({});
  if (!data) return <Loading error={error} />;
  const again = () => {
    reload();
    setRev((n) => n + 1);
  };
  const count = (a: any, counts: boolean) => {
    setCounting({ id: a.id });
    api(`/accounts/${a.id}`, { method: 'PATCH', body: { inFreeToSpend: counts } })
      .then(() => {
        setCounting({
          note: counts
            ? t('{account} now counts in free to spend.', { account: accountName(a) })
            : t('{account} no longer counts in free to spend.', { account: accountName(a) }),
        });
        again();
      })
      .catch((e) => setCounting({ error: e.message }));
  };
  const f = data.freeToSpend,
    b = f.breakdown;
  const lines: [string, number][] = [
    [t('In your account'), b.balance],
    [t('Still coming in'), b.expectedIncome],
    [t('Bills on the way'), -b.expectedPayments],
    [
      t('Everyday spending ({perDay} × {days} days)', { perDay: money0(b.dayToDayPerDay), days: f.daysLeft }),
      -b.dayToDay,
    ],
    [t('Set aside for goals'), -b.goals],
    ...(b.bills ? [[t('Set aside for yearly bills'), -b.bills] as [string, number]] : []),
  ];
  return (
    <Arranged
      page="home"
      parts={{
        nudges:
          data.nudges.length > 0 ? (
            <section className="card">
              <div className="row between">
                <h2>{t('New for you')}</h2>
                <a href="#nudges">{t('All nudges ›')}</a>
              </div>
              <NudgeList items={data.nudges} />
            </section>
          ) : (
            <Missed items={data.missed} />
          ),
        measures: <Measures key={`m${rev}`} screen="home" />,
        cover: <CoverHome />,
        tiles: <Tiles key={`t${rev}`} slot="home.tiles" />,
        free: (simple) => (
          <section className="card hero-card">
            <span className="eyebrow">
              {t('Free to spend')} <Term id="free-to-spend" />
            </span>
            <a className="plain" href="#free-to-spend" title={t('Show how this is calculated')}>
              <div className="hero">{money(f.amount)}</div>
            </a>
            <p className="hero-sub">
              {f.amount > 0
                ? rich("That's <b>{perDay} a day</b> for {days} days — payday is {date} 🎉", {
                    b: (text) => <b>{text}</b>,
                    perDay: money(f.perDay),
                    days: f.daysLeft,
                    date: day(f.periodEnd),
                  })
                : t("You're {amount} short until payday on {date}. Check what's coming up 👉", {
                    amount: money(-f.amount),
                    date: day(f.periodEnd),
                  })}
            </p>
            {simple ? (
              <a href="#free-to-spend">{t('How we got there ›')}</a>
            ) : (
              <>
                <details open>
                  <summary>{t('How we got there')}</summary>
                  <Swipe
                    id="fts"
                    label={t('Ways to show how free to spend is made up')}
                    views={[
                      {
                        key: 'list',
                        name: t('List'),
                        body: (
                          <table className="build">
                            <tbody>
                              {lines
                                .filter(([, v]) => v !== 0)
                                .map(([k, v]) => (
                                  <tr key={k}>
                                    <td>{k}</td>
                                    <td className="right num">
                                      {v < 0 ? '− ' : ''}
                                      {money(Math.abs(v))}
                                    </td>
                                  </tr>
                                ))}
                              <tr className="buffer-row">
                                <td>
                                  {t('Safety buffer')} <Term id="buffer" />
                                </td>
                                <td className="right num">
                                  <InlineMoney
                                    prefKey="safetyBuffer"
                                    label={t('Safety buffer')}
                                    value={b.buffer}
                                    sign="− "
                                    onSaved={again}
                                  />
                                </td>
                              </tr>
                              <tr className="sum">
                                <td>{t('Free to spend')}</td>
                                <td className="right num">{money(f.amount)}</td>
                              </tr>
                            </tbody>
                          </table>
                        ),
                      },
                      {
                        key: 'steps',
                        name: t('Steps'),
                        body: <Steps lines={[...lines, [t('Safety buffer'), -b.buffer]]} result={f.amount} />,
                      },
                      {
                        key: 'days',
                        name: t('Per day'),
                        body: <PerDay today={data.today} f={f} bills={data.billDays} incomes={data.incomeDays} />,
                      },
                    ]}
                  />
                  <a href="#free-to-spend">{t('Open it up: the data behind every line ›')}</a>
                </details>
                <MonthStart onSaved={again} />
              </>
            )}
          </section>
        ),
        income: <IncomeRhythmCard onSaved={again} />,
        comingup: (
          <section className="card">
            <h2>{t('Coming up')}</h2>
            <ComingUp
              items={data.upcoming}
              today={data.today}
              list={(items) => <Items items={items} empty="" />}
              empty={<Empty art="outlook">{t('Nothing on the radar for the next 30 days ✌️')}</Empty>}
            />
            <p>
              <a href="#outlook">{t('Full outlook · Can I afford this? ›')}</a>
            </p>
          </section>
        ),
        shared: <SharedCard />,
        allowances: <AllowancesCard />,
        spending: (
          <section className="card">
            <h2>{t('Your spending')}</h2>
            <p className="muted">
              {t('{amount} so far this month · {before} by this day last month', {
                amount: money0(data.monthToDate.now),
                before: money0(data.monthToDate.before),
              })}{' '}
              <Delta now={data.monthToDate.now} before={data.monthToDate.before} />
            </p>
            <Bars
              data={data.months.map((m: any) => ({
                label: month(m.month),
                value: m.spent ?? 0,
                title: monthYear(m.month),
              }))}
              format={money0}
              partialLast
            />
          </section>
        ),
        accounts: (simple) => (
          <section className="card">
            <h2>{t('Accounts')}</h2>
            {!simple && (
              <p className="muted small">
                {t(
                  'Switch an account on to count its balance in free to spend, or off to leave it out, for example for savings.',
                )}
              </p>
            )}
            <AccountList accounts={data.accounts} onCount={count} busy={counting.id} />
            {counting.error && (
              <p className="error" role="alert">
                {counting.error}
              </p>
            )}
            {counting.note && (
              <p className="muted small" role="status">
                {counting.note}
              </p>
            )}
            {!simple && (
              <>
                <h3>{t('Why your free-to-spend moved')}</h3>
                <table>
                  <tbody>
                    {data.history.map((h: any, i: number) => (
                      <tr key={i}>
                        <td className="muted nowrap">
                          {new Date(h.at).toLocaleDateString(locale, { day: 'numeric', month: 'short' })}
                        </td>
                        <td>{CAUSE[h.cause] ?? h.cause}</td>
                        <td className="right num">
                          {h.previous !== null && <span className="muted">{money0(h.previous)} → </span>}
                          {money0(h.value)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </section>
        ),
      }}
    />
  );
}

interface Period {
  id: string;
  name: string;
  from: string;
  to: string;
  prev?: { from: string; to: string };
  title?: string;
}
/** The periods to choose from. With a financial month that is not the calendar month, the first two follow it. */
function periods(today: string, fin?: any): Period[] {
  const now = new Date(today + 'T00:00:00Z'),
    y = now.getUTCFullYear(),
    m = now.getUTCMonth();
  const first = (yy: number, mm: number) => iso(new Date(Date.UTC(yy, mm, 1)));
  const fm: any[] = fin && fin.effectiveMode !== 'calendar' ? fin.months : [];
  if (fm.length >= 3) {
    const [before, last, cur] = fm.slice(-3);
    const span = (a: any) => `${day(a.start)} – ${day(a.end)}`;
    const sameDays = iso(
      new Date(
        new Date(last.start + 'T00:00:00Z').getTime() +
          (new Date(today + 'T00:00:00Z').getTime() - new Date(cur.start + 'T00:00:00Z').getTime()),
      ),
    );
    return [
      {
        id: 'this',
        name: t('This financial month'),
        from: cur.start,
        to: today,
        prev: { from: last.start, to: sameDays < last.end ? sameDays : last.end },
        title: span(cur),
      },
      {
        id: 'last',
        name: t('Last financial month'),
        from: last.start,
        to: last.end,
        prev: { from: before.start, to: before.end },
        title: span(last),
      },
      { id: '3m', name: t('Last 3 months'), from: fm[Math.max(0, fm.length - 4)].start, to: last.end },
      { id: 'year', name: t('This year'), from: first(y, 0), to: today },
    ];
  }
  return [
    { id: 'this', name: t('This month'), from: first(y, m), to: today },
    { id: 'last', name: t('Last month'), from: first(y, m - 1), to: iso(new Date(Date.UTC(y, m, 0))) },
    { id: '3m', name: t('Last 3 months'), from: first(y, m - 3), to: iso(new Date(Date.UTC(y, m, 0))) },
    { id: 'year', name: t('This year'), from: first(y, 0), to: today },
  ];
}

export function Insights() {
  const today = todayIs();
  const finQ = useData<any>('/financial-months?months=6');
  const fin = finQ.data;
  const finKey = fin ? `${fin.effectiveMode}:${fin.day}:${fin.shift}` : ''; // what follows the month is loaded again when its start changes
  const financial = !!fin && fin.effectiveMode !== 'calendar';
  const ps = useMemo(() => periods(today, fin), [today, fin]);
  const [periodId, setPeriod] = useState('last');
  const period = ps.find((p) => p.id === periodId) ?? ps[1];
  const [parent, setParent] = useState('');
  const [direction, setDirection] = useState('out');
  // What the list of transactions underneath shows: a category without levels below it, a merchant or a tag.
  const [pick, setPick] = useState<{ kind: string; id: string; name: string } | null>(null);
  const drill = (id: string) => {
    setParent(id);
    setPick(null);
  };
  // One month picked from the bars: everything on the page is about that month until it is let go.
  const [sel, setSel] = useState<{
    from: string;
    to: string;
    name: string;
    prev?: { from: string; to: string };
  } | null>(null);
  const shown = sel ?? period;
  // Nothing chosen = all accounts together.
  const accounts = (useData<any[]>('/accounts').data ?? []).filter((a) => a.status === 'active');
  const [only, setOnly] = useState<string[]>([]);
  const acc = only.length ? `&accounts=${only.join(',')}` : '';
  const { data, error } = useData<any>(
    `/insights?from=${shown.from}&to=${shown.to}${shown.prev ? `&prevFrom=${shown.prev.from}&prevTo=${shown.prev.to}` : ''}${sel ? `&trendTo=${period.to}` : ''}${financial ? '&financial=1' : ''}&direction=${direction}${parent ? `&parent=${parent}` : ''}${acc}`,
  );
  return (
    <>
      <div className="toolbar">
        <div className="seg">
          {ps.map((p) => (
            <button
              key={p.id}
              className={p.id === period.id ? 'on' : ''}
              title={p.title}
              onClick={() => {
                setPeriod(p.id);
                setSel(null);
                setPick(null);
              }}
            >
              {p.name}
            </button>
          ))}
        </div>
        <div className="seg">
          {[
            ['out', t('Spending')],
            ['in', t('Income')],
          ].map(([id, name]) => (
            <button
              key={id}
              className={id === direction ? 'on' : ''}
              onClick={() => {
                setDirection(id);
                drill('');
              }}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="toolbar">
        {accounts.length > 1 && (
          <div className="seg" title={t('Choose which accounts count; without a choice all of them do')}>
            <button className={only.length ? '' : 'on'} onClick={() => setOnly([])}>
              {t('All accounts')}
            </button>
            {accounts.map((a) => (
              <button
                key={a.id}
                className={only.includes(a.id) ? 'on' : ''}
                onClick={() => setOnly(only.includes(a.id) ? only.filter((x) => x !== a.id) : [...only, a.id])}
                title={a.ref}
              >
                {accountName(a)}
                {accountName(a) !== a.name ? ` · ${a.name}` : ''}
              </button>
            ))}
          </div>
        )}
      </div>
      <MonthStart onSaved={finQ.reload} />
      <Arranged
        page="insights"
        parts={{
          measures: <Measures key={`m${finKey}`} screen="insights" />,
          budgets: direction === 'out' && <Budgets key={`b${finKey}`} />,
          tiles: <Tiles slot="insights.tiles" />,
          breakdown: !data ? (
            <Loading error={error} />
          ) : (
            (() => {
              // The bars with the days they stand for, so one can be picked.
              const bars = data.trend.map((m: any, i: number) => {
                const from = m.from ?? m.month,
                  end = m.to ?? iso(new Date(Date.UTC(Number(m.month.slice(0, 4)), Number(m.month.slice(5, 7)), 0)));
                const before = data.trend[i - 1];
                return {
                  from,
                  to: end > today ? today : end,
                  name: m.label ? `${m.label} (${day(from)} – ${day(end > today ? today : end)})` : monthYear(m.month),
                  prev: m.from && before?.from ? { from: before.from, to: before.to } : undefined,
                };
              });
              const selected = sel ? bars.findIndex((b: any) => b.from === sel.from) : -1;
              return (
                <>
                  {sel && (
                    <div className="month-pick" data-month-pick>
                      <span>
                        {rich('Showing <b>{period}</b> only.', { b: (text) => <b>{text}</b>, period: sel.name })}
                      </span>
                      <button
                        className="link"
                        onClick={() => {
                          setSel(null);
                          setPick(null);
                        }}
                      >
                        {t('✕ Back to {period}', { period: period.name.toLowerCase() })}
                      </button>
                    </div>
                  )}
                  <div className="grid2">
                    <div className="stack">
                      <section className="card">
                        <h2>{direction === 'out' ? t('Where the money went') : t('Where the money came from')}</h2>
                        <p className="crumbs">
                          <button className="link" onClick={() => drill('')}>
                            {t('All categories')}
                          </button>
                          {data.trail.map((c: any) => (
                            <span key={c.id}>
                              {' '}
                              ›{' '}
                              <button className="link" onClick={() => drill(c.id)}>
                                {c.name}
                              </button>
                            </span>
                          ))}
                        </p>
                        <div className="hero small">{money(data.total)}</div>
                        <p className="muted">
                          {t('{from} – {to} · previous period {amount}', {
                            from: day(data.from),
                            to: day(data.to),
                            amount: money0(data.previousTotal),
                          })}{' '}
                          <Delta now={data.total} before={data.previousTotal} moreIsBad={direction === 'out'} />
                        </p>
                        <Ranked
                          rows={data.categories.map((c: any) => ({
                            id: c.id,
                            name: `${c.icon} ${c.name}`,
                            value: c.amount,
                            pick: true,
                            note: <Delta now={c.amount} before={c.previous} moreIsBad={direction === 'out'} />,
                          }))}
                          format={money0}
                          onPick={(id) => {
                            const c = data.categories.find((x: any) => x.id === id);
                            if (c.drill) drill(id);
                            else setPick({ kind: 'category', id, name: c.name });
                          }}
                        />
                      </section>
                      <Moments
                        items={data.moments ?? []}
                        period={`${sel ? sel.name.split(' (')[0] : period.name} · ${day(data.from)} – ${day(data.to)}`}
                        money={money}
                        picked={pick?.kind === 'category' ? pick.id : undefined}
                        onPick={(m) => {
                          setPick({ kind: 'category', id: m.id, name: m.name });
                          setTimeout(
                            () =>
                              document
                                .querySelector('[data-tx-pick]')
                                ?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
                            50,
                          );
                        }}
                      />
                    </div>
                    <section className="card">
                      <h2>
                        {financial ? t('Per financial month') : t('Per month')}
                        {data.trail.length ? `: ${data.trail[data.trail.length - 1].name}` : ''}
                      </h2>
                      <p className="muted small">
                        {sel
                          ? t(
                              'Click a month to see the categories, merchants and transactions of that month only; click it again to let go.',
                            )
                          : t('Click a month to see the categories, merchants and transactions of that month only.')}
                      </p>
                      <Bars
                        data={data.trend.map((m: any) => ({
                          label: m.label ? m.label.slice(0, 3) : month(m.month),
                          value: m.amount,
                          title: m.label ? `${m.label}: ${day(m.from)} – ${day(m.to)}` : monthYear(m.month),
                        }))}
                        format={money0}
                        partialLast={bars.length > 0 && bars[bars.length - 1].to === today}
                        selected={selected >= 0 ? selected : null}
                        onPick={(i) => {
                          setPick(null);
                          setSel(selected === i ? null : bars[i]);
                        }}
                      />
                      <h2>
                        {sel ? t('Top merchants in {period}', { period: sel.name.split(' (')[0] }) : t('Top merchants')}
                      </h2>
                      <Ranked
                        rows={data.merchants.map((m: any) => ({
                          id: m.id,
                          name: m.name === 'Unknown' ? t('Other / unknown') : m.name,
                          value: m.amount,
                          pick: true,
                          note: <span className="muted">{m.count}×</span>,
                        }))}
                        format={money0}
                        onPick={(id) => {
                          const m = data.merchants.find((x: any) => x.id === id);
                          // A merchant the app knows has a page of its own; what it could not name is listed here.
                          if (m.name === 'Unknown') setPick({ kind: 'merchant', id, name: m.name });
                          else location.hash = `merchant/${id}`;
                        }}
                      />
                      {data.tags.length > 0 && (
                        <>
                          <h2>{t('Your tags')}</h2>
                          <Ranked
                            rows={data.tags.map((g: any) => ({
                              id: g.tag,
                              name: `#${g.tag}`,
                              value: g.amount,
                              pick: true,
                              note: <span className="muted">{g.count}×</span>,
                            }))}
                            format={money0}
                            onPick={(id) => setPick({ kind: 'tag', id, name: `#${id}` })}
                          />
                        </>
                      )}
                    </section>
                  </div>
                  {(pick || parent) && (
                    <div data-tx-pick>
                      <TxTable
                        title={t('Transactions: {name}', {
                          name: pick ? pick.name : (data.trail[data.trail.length - 1]?.name ?? ''),
                        })}
                        query={`from=${shown.from}&to=${shown.to}&direction=${direction}${parent ? `&category=${parent}` : ''}${pick ? `&${pick.kind}=${encodeURIComponent(pick.id)}` : ''}${acc}`}
                      />
                    </div>
                  )}
                  {!pick && !parent && (
                    <p className="muted small">
                      {t(
                        'Tip: click a category or tag to see the transactions behind it, and a merchant for its own page.',
                      )}
                    </p>
                  )}
                </>
              );
            })()
          ),
          review: <ReviewCard />,
          trips: <TripsCard />,
        }}
      />
    </>
  );
}

/** The balance without its monthly heartbeat: the average over a month, past and ahead, and where it is heading. */
function BalanceTrend({ trend }: { trend: any }) {
  const [table, setTable] = useState(false);
  if (!trend || trend.averageNow == null)
    return (
      <section className="card" data-balance-trend>
        <h2>{t('Where your balance is heading')}</h2>
        <p className="muted">{t('The trend appears once there is a month of history on your accounts.')}</p>
      </section>
    );
  const per = (v: number) =>
    t('{amount} a month', { amount: `${v > 0 ? '+' : v < 0 ? '−' : ''}${money0(Math.abs(v))}` });
  const months = trend.days.filter((d: any) => d.date.endsWith('-01') || d === trend.days[trend.days.length - 1]);
  return (
    <section className="card" data-balance-trend>
      <h2>{t('Where your balance is heading')}</h2>
      <p className="muted">
        {t(
          'Your balance jumps on payday and slides until the next one. The thick line is the average over the {days} days up to each day, so the jump is gone and the direction is left.',
          { days: trend.window },
        )}
      </p>
      <div className="stats trend-stats">
        <div className="card stat">
          <span>{t('Average balance now')}</span>
          <b>{money0(trend.averageNow)}</b>
          <small className="muted">{t('over the last {days} days', { days: trend.window })}</small>
        </div>
        {trend.perMonth != null && (
          <div className="card stat">
            <span>{plural(trend.monthsBack, 'Last month', 'Last {n} months')}</span>
            <b>{per(trend.perMonth)}</b>
            <small className="muted">{t('from {amount}', { amount: money0(trend.averageBefore) })}</small>
          </div>
        )}
        {trend.aheadPerMonth != null && (
          <div className="card stat">
            <span>{t('Expected ahead')}</span>
            <b>{per(trend.aheadPerMonth)}</b>
            <small className="muted">{t('from what is predicted')}</small>
          </div>
        )}
      </div>
      <TrendLine
        data={trend.days.map((d: any) => ({ x: d.date, y: d.balance, avg: d.average, ahead: d.ahead }))}
        format={money0}
        label={day}
        tick={month}
      />
      <div className="row between">
        <span className="muted small">{t('The accounts you spend from; savings are in the Picture.')}</span>
        <button className="link" onClick={() => setTable(!table)}>
          {table ? t('Hide the table') : t('Show as a table')}
        </button>
      </div>
      {table && (
        <div className="pic-table">
          <table className="table">
            <thead>
              <tr>
                <th>{t('Day')}</th>
                <th className="num">{t('Balance')}</th>
                <th className="num">{t('Average over a month')}</th>
              </tr>
            </thead>
            <tbody>
              {months.map((d: any) => (
                <tr key={d.date}>
                  <td>{d.ahead ? t('{date} (expected)', { date: day(d.date) }) : day(d.date)}</td>
                  <td className="num">{money0(d.balance)}</td>
                  <td className="num">{d.average == null ? '—' : money0(d.average)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function Outlook() {
  const [days, setDays] = useState(60);
  const { data, error, reload } = useData<any>(`/outlook?days=${days}`);
  const [rev, setRev] = useState(0);
  if (!data) return <Loading error={error} />;
  const incomes = [
    ...data.items.filter((i: any) => i.amount > 0 && i.amount > 100000).map((i: any) => ({ x: i.date, text: i.name })),
    ...(data.events ?? []).map((e: any) => ({ x: e.date, text: e.text, tone: 'warn' as const })),
  ];
  return (
    <>
      <div className="toolbar">
        <div className="seg">
          {[30, 60, 90].map((d) => (
            <button key={d} className={d === days ? 'on' : ''} onClick={() => setDays(d)}>
              {t('{n} days', { n: d })}
            </button>
          ))}
        </div>
      </div>
      <Arranged
        page="outlook"
        parts={{
          missed: <Missed items={data.missed} />,
          measures: <Measures key={`m${rev}`} screen="outlook" />,
          tiles: <Tiles key={`t${rev}`} slot="outlook.tiles" />,
          stats: (
            <div className="stats five">
              <div className="card stat">
                <span>{t('Balance now')}</span>
                <b>{money(data.balance)}</b>
              </div>
              <div className="card stat">
                <span>{t('Expected income')}</span>
                <b>{money(data.totals.income)}</b>
              </div>
              <div className="card stat">
                <span>{t('Expected payments')}</span>
                <b>{money(data.totals.payments)}</b>
              </div>
              <div className="card stat">
                <span>
                  {t('Lowest point')} <Term id="overdraft" />
                </span>
                <b>{money(data.lowPoint.balance)}</b>
                <small className="muted">{t('on {date}', { date: day(data.lowPoint.date) })}</small>
              </div>
              <div className="card stat" data-outlook-buffer>
                <span>
                  {t('Safety buffer')} <Term id="buffer" />
                </span>
                <b>
                  <InlineMoney
                    prefKey="safetyBuffer"
                    label={t('Safety buffer')}
                    value={data.buffer}
                    onSaved={() => {
                      reload();
                      setRev((n) => n + 1);
                    }}
                  />
                </b>
                <small className={data.buffer && data.lowPoint.balance < data.buffer ? 'conn-flag' : 'muted'}>
                  {!data.buffer
                    ? t('the amount you always want to keep')
                    : data.lowPoint.balance < data.buffer
                      ? t('lowest point is {amount} below it', { amount: money0(data.buffer - data.lowPoint.balance) })
                      : t('lowest point stays {amount} above it', {
                          amount: money0(data.lowPoint.balance - data.buffer),
                        })}
                </small>
              </div>
            </div>
          ),
          projection: (
            <section className="card">
              <h2>{t('Projected balance')}</h2>
              <p className="muted">
                {t(
                  'Expected payments and incomes on their dates, plus your usual day-to-day spending of {amount} per day.',
                  {
                    amount: money0(data.dayToDayPerDay),
                  },
                )}
              </p>
              <Line
                data={data.projection.map((p: any) => ({ x: p.date, y: p.balance }))}
                format={money0}
                label={day}
                markers={incomes}
                reference={
                  data.buffer
                    ? { y: data.buffer, text: t('Your buffer {amount}', { amount: money0(data.buffer) }) }
                    : undefined
                }
              />
            </section>
          ),
          afford: <AffordCheck onPlanned={reload} />,
          trend: <BalanceTrend trend={data.trend} />,
          nextstep: <NextStepCard onDone={() => setRev((n) => n + 1)} />,
          yearahead: <YearAhead />,
          expected: (
            <section className="card">
              <h2>{t('Expected payments and incomes')}</h2>
              <Items items={data.items} empty={t('Nothing expected.')} />
            </section>
          ),
          elsewhere: data.elsewhere?.length > 0 && (
            <section className="card" data-elsewhere>
              <h2>{t('On your other accounts')}</h2>
              <p className="muted small">
                {t(
                  "What is expected on accounts that don't count in free to spend, such as the arriving side of a transfer to your savings. Not in the totals above.",
                )}
              </p>
              <Items items={data.elsewhere} empty="" />
            </section>
          ),
          seasonal: <Seasonal />,
        }}
      />
    </>
  );
}

export function Transactions() {
  // Filters can come in with the link, e.g. #transactions?tag=holiday or from a drill-down in Insights.
  const start = useMemo(() => new URLSearchParams(location.hash.split('?')[1] ?? ''), []);
  const [q, setQ] = useState(start.get('q') ?? '');
  const [search, setSearch] = useState(start.get('q') ?? '');
  const [category, setCategory] = useState(start.get('category') ?? '');
  const [account, setAccount] = useState(start.get('account') ?? '');
  const [from, setFrom] = useState(start.get('from') ?? '');
  const [to, setTo] = useState(start.get('to') ?? '');
  const [tag, setTag] = useState(start.get('tag') ?? '');
  const merchant = start.get('merchant') ?? '',
    direction = start.get('direction') ?? '',
    series = start.get('series') ?? '';
  const tags = useData<any[]>('/tags');
  const [offset, setOffset] = useState(0);
  const accounts = useData<any[]>('/accounts');
  const cats = useData<any[]>('/categories');
  const { data, error, reload } = useData<any>(
    `/transactions?limit=50&offset=${offset}&q=${encodeURIComponent(search)}${category ? `&category=${category}` : ''}${account ? `&account=${account}` : ''}${from ? `&from=${from}` : ''}${to ? `&to=${to}` : ''}${tag ? `&tag=${encodeURIComponent(tag)}` : ''}${merchant ? `&merchant=${merchant}` : ''}${direction ? `&direction=${direction}` : ''}${series ? `&series=${series}` : ''}`,
  );
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(q);
      setOffset(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [q]);
  const setCat = (id: string, categoryId: string) =>
    api(`/transactions/${id}`, { method: 'PATCH', body: { categoryId } }).then(reload);
  return (
    <section className="card">
      <div className="toolbar">
        <input placeholder={t('Search merchant or description')} value={q} onChange={(e) => setQ(e.target.value)} />
        <select
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setOffset(0);
          }}
        >
          <option value="">{t('All categories')}</option>
          {(cats.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {'  '.repeat(c.level - 1)}
              {c.name}
            </option>
          ))}
        </select>
        <select
          value={account}
          onChange={(e) => {
            setAccount(e.target.value);
            setOffset(0);
          }}
        >
          <option value="">{t('All accounts')}</option>
          {(accounts.data ?? []).map((a) => (
            <option key={a.id} value={a.id}>
              {accountName(a)}
              {accountName(a) !== a.name ? ` · ${a.name}` : ''}
            </option>
          ))}
        </select>
        <select
          value={tag}
          onChange={(e) => {
            setTag(e.target.value);
            setOffset(0);
          }}
        >
          <option value="">{t('All tags')}</option>
          {(tags.data ?? []).map((g) => (
            <option key={g.tag} value={g.tag}>
              #{g.tag} ({g.count})
            </option>
          ))}
        </select>
        <label className="inline muted small">
          {t('From')}
          <input
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setOffset(0);
            }}
          />
        </label>
        <label className="inline muted small">
          {t('to')}
          <input
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setOffset(0);
            }}
          />
        </label>
        {data && <span className="muted small">{plural(data.total, '{n} transaction', '{n} transactions')}</span>}
        {(merchant || direction || series) && <a href="#transactions">{t('Clear filters ×')}</a>}
      </div>
      {!data ? (
        <Loading error={error} />
      ) : (
        <>
          <table className="tx">
            <thead>
              <tr>
                <th />
                <th>{t('What')}</th>
                <th>{t('Category')}</th>
                <th className="right">{t('Amount')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.items.map((tx: any) => (
                <tr key={tx.id}>
                  <td className="ava-cell">
                    <Logo src={tx.logo} icon={tx.icon} />
                  </td>
                  <td>
                    <span className="muted small nowrap">{day(tx.date)} · </span>
                    <a className="plain" href={`#transactions/${tx.id}`} title={t('Open the details')}>
                      <b>{tx.merchant === 'Unknown' ? (tx.counterparty ?? tx.description) : tx.merchant}</b>
                    </a>
                    {tx.product === 'loan' ? (
                      <span className="tag" data-loan-tag>
                        {t('loan')}
                        {tx.purpose ? ` · ${tx.purpose.toLowerCase()}` : ''}
                      </span>
                    ) : (
                      tx.recurring && <span className="tag">{t('recurring')}</span>
                    )}
                    {tx.sharedOut > 0 && (
                      <span className="tag" data-split-tag>
                        {t('split · yours {amount}', { amount: money(-tx.amount - tx.sharedOut) })}
                      </span>
                    )}
                    {tx.splitOut > 0 && (
                      <span className="tag" data-parts-tag>
                        {t('divided over categories')}
                      </span>
                    )}
                    {tx.hasReceipt && (
                      <span className="tag" data-receipt-tag title={t('A photo of the receipt is kept with it')}>
                        {t('🧾 receipt')}
                      </span>
                    )}{' '}
                    <TagChips tags={tx.tags} />
                    <div className="muted small">
                      {tx.description} · {tx.account}
                    </div>
                  </td>
                  <td>
                    <select
                      className="quiet"
                      value={tx.categoryId}
                      onChange={(e) => setCat(tx.id, e.target.value)}
                      aria-label={t('Category')}
                    >
                      {categoryChoices(cats.data, tx.categoryId).map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.icon} {c.label}
                        </option>
                      ))}
                    </select>
                    {tx.categorySource === 'user' && <span className="tag">{t('changed by you')}</span>}
                  </td>
                  <td className="right">
                    <Amount v={tx.amount} />
                  </td>
                  <td className="right">
                    <a className="plain" href={`#transactions/${tx.id}`} title={t('Details and tags')}>
                      ›
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="pager">
            <button disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 50))}>
              {t('‹ Newer')}
            </button>
            <span className="muted">
              {t('{from}–{to} of {total}', {
                from: data.total ? offset + 1 : 0,
                to: Math.min(offset + 50, data.total),
                total: data.total,
              })}
            </span>
            <button disabled={offset + 50 >= data.total} onClick={() => setOffset(offset + 50)}>
              {t('Older ›')}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

const STATUS: Record<string, [string, string]> = {
  active: [t('Pattern'), 'good'],
  candidate: [t('Not sure'), 'warn'],
  paused: [t('Paused'), ''],
  rejected: [t('Not a pattern'), ''],
  ended: [t('Stopped'), ''],
  lapsed: [t('Stopped'), ''],
};
const euros = (v: string) => Math.round(Number(v.replace(',', '.')) * 100);

/** Add a pattern by hand, or plan a single payment or income. */
function PlanForm({ kind, accounts, onDone }: { kind: 'pattern' | 'once'; accounts: any[]; onDone: () => void }) {
  const [f, setF] = useState<any>({
    name: '',
    direction: 'out',
    cadence: 'monthly',
    amount: '',
    date: todayIs(),
    accountId: accounts[0]?.id ?? '',
  });
  const [error, setError] = useState('');
  const cents = euros(f.amount || '0');
  const save = () =>
    (kind === 'pattern'
      ? api('/recurring', {
          method: 'POST',
          body: {
            name: f.name,
            direction: f.direction,
            cadence: f.cadence,
            amount: cents,
            nextDate: f.date,
            accountId: f.accountId,
          },
        })
      : api('/expected', {
          method: 'POST',
          body: { name: f.name, amount: f.direction === 'out' ? -cents : cents, date: f.date, accountId: f.accountId },
        })
    )
      .then(onDone)
      .catch((e) => setError(e.message));
  const set = (p: any) => setF({ ...f, ...p });
  return (
    <div className="row form-row">
      <input
        placeholder={kind === 'pattern' ? t('Name, e.g. Rent') : t('Name, e.g. Car repair')}
        value={f.name}
        onChange={(e) => set({ name: e.target.value })}
      />
      <select value={f.direction} onChange={(e) => set({ direction: e.target.value })}>
        <option value="out">{t('I pay')}</option>
        <option value="in">{t('I receive')}</option>
      </select>
      <input
        placeholder={t('Amount in €')}
        inputMode="decimal"
        value={f.amount}
        onChange={(e) => set({ amount: e.target.value })}
      />
      {kind === 'pattern' && (
        <select value={f.cadence} onChange={(e) => set({ cadence: e.target.value })}>
          {Object.entries(CADENCE).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      )}
      <label className="inline muted small">
        {kind === 'pattern' ? t('next on') : t('on')}
        <input type="date" min={todayIs()} value={f.date} onChange={(e) => set({ date: e.target.value })} />
      </label>
      <select value={f.accountId} onChange={(e) => set({ accountId: e.target.value })}>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
      <button className="primary" disabled={!f.name.trim() || !(cents > 0) || !f.accountId} onClick={save}>
        {t('Add')}
      </button>
      <button onClick={onDone}>{t('Cancel')}</button>
      {error && <span className="error">{error}</span>}
    </div>
  );
}

export function Recurring() {
  const { data, error, reload } = useData<any[]>('/recurring');
  const planned = useData<any[]>('/expected');
  const known = useData<any[]>('/commitments');
  const accounts = useData<any[]>('/accounts');
  const [form, setForm] = useState<'pattern' | 'once' | null>(null);
  if (!data) return <Loading error={error} />;
  const own = (accounts.data ?? []).filter((a) => a.status === 'active');
  const done = () => {
    setForm(null);
    reload();
    planned.reload();
    known.reload();
  };
  const set = (id: string, status: string) =>
    api(`/recurring/${id}`, { method: 'PATCH', body: { status } }).then(reload);
  const remove = (s: any) =>
    confirm(t('Remove "{name}" from your patterns?', { name: s.name })) &&
    (s.manual ? api(`/recurring/${s.id}`, { method: 'DELETE' }).then(reload) : set(s.id, 'rejected'));
  const group = (title: string, hint: string, rows: any[]) =>
    rows.length > 0 && (
      <section className="card">
        <h2>{title}</h2>
        <p className="muted">{hint}</p>
        <table className="cards">
          <thead>
            <tr>
              <th>{t('Name')}</th>
              <th>{t('Status')}</th>
              <th>{t('Rhythm')}</th>
              <th>{t('Next expected')}</th>
              <th className="right">{t('Amount')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id}>
                <td>
                  <span className="ava inline">{s.icon}</span>
                  <a
                    className="plain"
                    href={`#recurring/${s.id}`}
                    title={t('Show how this is predicted and its transactions')}
                  >
                    <b>{s.name}</b>
                  </a>
                  {s.purpose && (
                    <span className="tag purpose" data-purpose-tag>
                      {s.purpose}
                    </span>
                  )}
                  {s.product === 'mortgage' && (
                    <span className="tag" data-product-tag>
                      {t('mortgage')}
                    </span>
                  )}
                  {s.product === 'investment' && (
                    <span className="tag" data-product-tag>
                      {t('investing')}
                    </span>
                  )}
                  {s.product === 'insurance' && (
                    <span className="tag" data-product-tag>
                      {t('insurance')}
                    </span>
                  )}
                  {s.product === 'loan' && (
                    <span className="tag" data-product-tag>
                      {t('loan')}
                    </span>
                  )}
                  <div className="muted small">
                    {s.manual
                      ? t('Added by you')
                      : t('{category} · seen {n}× · last on {date}', {
                          category: s.category,
                          n: s.occurrences,
                          date: day(s.lastSeen),
                        })}
                    {s.endDate
                      ? ` · ${
                          s.endSource === 'bank'
                            ? t('until {date} (bank order)', { date: dayYear(s.endDate) })
                            : t('until {date}', { date: dayYear(s.endDate) })
                        }`
                      : ''}
                  </div>
                </td>
                <td>
                  <span className={`status ${STATUS[s.status]?.[1]}`}>{STATUS[s.status]?.[0] ?? s.status}</span>
                  <div className="muted small">
                    {s.manual
                      ? t('your own')
                      : s.confirmed
                        ? t('confirmed by you')
                        : s.seenTwice && s.status === 'active'
                          ? t('seen twice, waiting for the third')
                          : t('{pct}% sure', { pct: Math.round(s.confidence * 100) })}
                  </div>
                </td>
                <td>{CADENCE[s.cadence]}</td>
                <td className="nowrap">{s.status === 'active' ? day(s.nextExpected) : '—'}</td>
                <td className="right">
                  <Amount v={s.direction === 'out' ? -s.amount : s.amount} />
                  {s.min !== s.max && (
                    <div className="muted small">
                      {money0(s.min)}–{money0(s.max)}
                    </div>
                  )}
                </td>
                <td className="right nowrap">
                  {s.status === 'candidate' && (
                    <>
                      <button className="primary" onClick={() => set(s.id, 'active')}>
                        {t('Accept')}
                      </button>
                      <button onClick={() => set(s.id, 'rejected')}>{t('Reject')}</button>
                    </>
                  )}
                  {s.status === 'active' && (
                    <>
                      <button onClick={() => set(s.id, 'paused')}>{t('Pause')}</button>
                      <button onClick={() => remove(s)}>{t('Remove')}</button>
                    </>
                  )}
                  {s.status === 'paused' && (
                    <>
                      <button onClick={() => set(s.id, 'active')}>{t('Resume')}</button>
                      <button onClick={() => remove(s)}>{t('Remove')}</button>
                    </>
                  )}
                  {['rejected', 'ended', 'lapsed'].includes(s.status) && (
                    <button onClick={() => set(s.id, 'active')}>{t('Use as pattern')}</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    );
  const by = (...st: string[]) => data.filter((s) => st.includes(s.status));
  return (
    <>
      <div className="page-head">
        <div>
          <h1>
            {t('Recurring')} <Term id="fixed-costs" />
          </h1>
          <p className="muted">
            {t(
              'Patterns we found in your transactions, and the ones you add yourself. Patterns feed your outlook and free to spend.',
            )}
          </p>
        </div>
        <div className="row">
          <button onClick={() => setForm('once')}>{t('+ Plan a one-off')}</button>
          <button className="primary" onClick={() => setForm('pattern')}>
            {t('+ Add pattern')}
          </button>
        </div>
      </div>
      {form &&
        (own.length ? (
          <PlanForm key={form} kind={form} accounts={own} onDone={done} />
        ) : (
          <p className="muted">{t('Add an account first, under Admin.')}</p>
        ))}
      <Arranged
        page="recurring"
        parts={{
          subscriptions: <Subscriptions />,
          insurance: <InsuranceSummary rows={data} />,
          loans: <LoanSummary rows={data} />,
          candidates: group(
            t('Not sure: is this a pattern?'),
            t('Found with less certainty. Accept to use it in your outlook, or reject it.'),
            by('candidate'),
          ),
          announced: (known.data?.length ?? 0) > 0 && (
            <section className="card">
              <h2>
                {t('Announced and scheduled')} <Term id="direct-debit" />
              </h2>
              <p className="muted">
                {t(
                  'Direct debits that were announced with an invoice, and payment orders scheduled at the bank. Exact amounts and dates: they take the place of a prediction, and leave the list when the booking arrives.',
                )}
              </p>
              <table className="cards plain">
                <tbody>
                  {known.data!.map((k) => (
                    <tr key={k.id} className={k.status === 'open' ? '' : 'off'}>
                      <td>
                        <b>{k.name}</b>
                        <span className="tag">
                          {k.kind === 'direct_debit'
                            ? t('direct debit')
                            : k.cadence
                              ? t('order · {cadence}', { cadence: CADENCE[k.cadence].toLowerCase() })
                              : t('order · once')}
                        </span>
                        <div className="muted small">
                          {k.account}
                          {k.description ? ` · ${k.description}` : ''}
                          {k.status === 'open' && k.replacesAmount != null
                            ? ` · ${t('replaces the predicted {amount} of {date}', {
                                amount: money(Math.abs(k.replacesAmount)),
                                date: day(k.replacesDate),
                              })}`
                            : ''}
                          {k.settled > 0 && k.status === 'open' ? ` · ${t('paid {n}×', { n: k.settled })}` : ''}
                        </div>
                      </td>
                      <td className="nowrap">
                        {k.status === 'open' ? (
                          dayLong(k.date)
                        ) : k.status === 'collected' ? (
                          <a href={`#transactions/${k.lastTransactionId}`}>{t('Booked ›')}</a>
                        ) : (
                          t('Cancelled')
                        )}
                      </td>
                      <td className="right">
                        <Amount v={k.amount} />
                      </td>
                      <td className="right">
                        {k.status === 'open' && (
                          <button onClick={() => api(`/commitments/${k.id}`, { method: 'DELETE' }).then(done)}>
                            {t('Cancel')}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ),
          planned: (planned.data?.length ?? 0) > 0 && (
            <section className="card">
              <h2>{t('Planned one-offs')}</h2>
              <p className="muted">
                {t(
                  'Single payments or incomes you expect. They count in your outlook and free to spend until their date has passed.',
                )}
              </p>
              <table className="cards plain">
                <tbody>
                  {planned.data!.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <b>{p.name}</b>
                        <div className="muted small">{p.account}</div>
                      </td>
                      <td className="nowrap">{dayLong(p.date)}</td>
                      <td className="right">
                        <Amount v={p.amount} />
                      </td>
                      <td className="right">
                        <button onClick={() => api(`/expected/${p.id}`, { method: 'DELETE' }).then(done)}>
                          {t('Remove')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ),
          income: group(
            t('Income'),
            t('Used to predict when money comes in.'),
            by('active').filter((s) => s.direction === 'in'),
          ),
          payments: group(
            t('Payments'),
            t('Used to predict upcoming payments and your free-to-spend amount.'),
            by('active').filter((s) => s.direction === 'out'),
          ),
          unused: group(
            t('Not used'),
            t('Paused, stopped, or marked as not a pattern. Not used in predictions.'),
            by('ended', 'paused', 'rejected', 'lapsed'),
          ),
        }}
      />
    </>
  );
}
