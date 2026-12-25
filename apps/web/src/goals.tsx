import { Arranged } from './layout';
import { Term } from './term';
import { useEffect, useState } from 'react';
import type {
  AnswerOf,
  CategoryView,
  Goals as GoalRoutes,
  GoalList,
  GoalView,
  PaydayAnswer,
  SetAsideView,
} from '@patpfm/api-contract';
import { addMonthsTo, api, money, money0, todayIs } from './api';
import { PotsCard } from './pots';
import { ChallengesCard } from './challenges';
import { useData } from './usedata';
import { Measures } from './widgets';
import { Empty } from './art';
import { LifeEvents } from './lifeevents';
import { locale, rich, t } from './i18n';

const STATE: Record<GoalView['state'], [string, string]> = {
  reached: [t('Reached 🎉'), 'good'],
  ahead: [t('Ahead of schedule'), 'good'],
  on_track: [t('On track'), 'good'],
  behind: [t('Behind schedule'), 'warn'],
  overdue: [t('Past the target date'), 'warn'],
  not_started: [t('Starts later'), ''],
};
const euros = (v: string) => Math.round(Number(String(v).replace(',', '.')) * 100);
const dayYear = (s: string) =>
  new Date(s + 'T00:00:00Z').toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
const inMonths = (n: number) => addMonthsTo(todayIs(), n);

/** The form as typed: amounts in euros, as text. */
interface GoalFields {
  name: string;
  categoryId: string;
  target: string;
  balance: string;
  startDate: string;
  targetDate: string;
  monthly: string;
}

function GoalForm({ goal, categories, onDone }: { goal?: GoalView; categories: CategoryView[]; onDone: () => void }) {
  const [f, setF] = useState<GoalFields>(
    goal
      ? {
          name: goal.name,
          categoryId: goal.categoryId ?? '',
          target: String(goal.target / 100),
          balance: String(goal.balance / 100),
          startDate: goal.startDate,
          targetDate: goal.targetDate,
          monthly: goal.monthlyReservation ? String(goal.monthlyReservation / 100) : '',
        }
      : {
          name: '',
          categoryId: '',
          target: '',
          balance: '',
          startDate: todayIs(),
          targetDate: inMonths(12),
          monthly: '',
        },
  );
  const [error, setError] = useState('');
  const set = (p: Partial<GoalFields>) => setF({ ...f, ...p });
  const body = {
    name: f.name,
    categoryId: f.categoryId || null,
    targetAmount: euros(f.target || '0'),
    balance: euros(f.balance || '0'),
    startDate: f.startDate,
    targetDate: f.targetDate,
    monthlyReservation: euros(f.monthly || '0'),
  };
  const save = () =>
    api(goal ? `/goals/${goal.id}` : '/goals', { method: goal ? 'PATCH' : 'POST', body })
      .then(onDone)
      .catch((e) => setError(e.message));
  return (
    <section className="card goal-form">
      <h2>{goal ? t('Change {name}', { name: goal.name }) : t('New savings goal')}</h2>
      <div className="fields">
        <label>
          {t('Name')}
          <input
            autoFocus
            value={f.name}
            maxLength={80}
            placeholder={t('e.g. Summer trip')}
            onChange={(e) => set({ name: e.target.value })}
          />
        </label>
        <label>
          {t('Category')} <span className="muted">{t('(optional)')}</span>
          <select value={f.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>
            <option value="">{t('None')}</option>
            {categories
              .filter((c) => c.kind === 'expense')
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {'  '.repeat(c.level - 1)}
                  {c.icon} {c.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          {t('Target amount in €')}
          <input
            inputMode="decimal"
            value={f.target}
            placeholder="1500"
            onChange={(e) => set({ target: e.target.value })}
          />
        </label>
        <label>
          {t('Saved so far in €')}
          <input
            inputMode="decimal"
            value={f.balance}
            placeholder="0"
            onChange={(e) => set({ balance: e.target.value })}
          />
        </label>
        <label>
          {t('Start date')}
          <input type="date" value={f.startDate} onChange={(e) => set({ startDate: e.target.value })} />
        </label>
        <label>
          {t('Target date')}
          <input type="date" value={f.targetDate} onChange={(e) => set({ targetDate: e.target.value })} />
        </label>
        <label className="span2">
          {t('Set aside each month in €')}{' '}
          <span className="muted">{t('(optional: this amount is kept out of your free to spend)')}</span>
          <input
            inputMode="decimal"
            value={f.monthly}
            placeholder="0"
            onChange={(e) => set({ monthly: e.target.value })}
          />
        </label>
      </div>
      <div className="row end">
        {error && <span className="error">{error}</span>}
        <button onClick={onDone}>{t('Cancel')}</button>
        <button className="primary" disabled={!f.name.trim() || !(body.targetAmount > 0)} onClick={save}>
          {goal ? t('Save') : t('Add goal')}
        </button>
      </div>
    </section>
  );
}

function GoalCard({
  g,
  milestones,
  onEdit,
  reload,
}: {
  g: GoalView;
  milestones: number[];
  onEdit: () => void;
  reload: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [state, tone] = STATE[g.state];
  const move = (sign: 1 | -1) =>
    api<AnswerOf<typeof GoalRoutes.change, 200>>(`/goals/${g.id}`, {
      method: 'PATCH',
      body: { deposit: sign * euros(amount) },
    })
      .then((r) => {
        setAmount('');
        setNote(r.nudges ? t('Milestone reached: see your nudges 🔔') : '');
        reload();
      })
      .catch((e) => setNote(e.message));
  const fix = (body: { monthlyReservation: number } | { targetDate: string }) =>
    api(`/goals/${g.id}`, { method: 'PATCH', body })
      .then(() => {
        setNote(
          'monthlyReservation' in body ? t('Set aside: it is part of your payday plan from now on.') : t('Date moved.'),
        );
        reload();
      })
      .catch((e) => setNote(e.message));
  const pct = Math.min(100, g.progress);
  const expected = g.target > 0 ? Math.min(100, (g.expectedByNow / g.target) * 100) : 0;
  return (
    <section className="card goal" id={`goals-${g.id}`}>
      <div className="row between">
        <div className="row">
          <span className="ava">{g.icon}</span>
          <div>
            <h2>{g.name}</h2>
            <div className="muted small">
              {g.category ? `${g.category} · ` : ''}
              {dayYear(g.startDate)} → {dayYear(g.targetDate)}
            </div>
          </div>
        </div>
        <span className={`status ${tone}`}>{state}</span>
      </div>
      <div className="goal-amount">
        <b>{money(g.balance)}</b>
        <span className="muted">
          {' '}
          {t('of {target}', { target: money0(g.target) })} · {Math.floor(g.progress)}%
        </span>
      </div>
      <div
        className="meter"
        role="img"
        aria-label={t('{saved}% saved; by now {expected}% would be on schedule', {
          saved: Math.floor(g.progress),
          expected: Math.round(expected),
        })}
      >
        {pct > 0 && <i style={{ width: `${pct}%` }} />}
        {milestones
          .filter((m) => m < 100)
          .map((m) => (
            <span key={m} className={`tick ${g.progress >= m ? 'done' : ''}`} style={{ left: `${m}%` }} />
          ))}
        {g.state !== 'reached' && g.state !== 'not_started' && (
          <span
            className="due"
            style={{ left: `${expected}%` }}
            title={t('On schedule you would have {amount} by now', { amount: money0(g.expectedByNow) })}
          />
        )}
      </div>
      <div className="meter-scale muted small">
        {milestones
          .filter((m) => m < 100)
          .map((m) => (
            <span key={m} style={{ left: `${m}%` }}>
              {m}%
            </span>
          ))}
      </div>
      <dl className="goal-facts">
        <div>
          <dt>{t('Still to save')}</dt>
          <dd>{money0(g.remaining)}</dd>
        </div>
        <div>
          <dt>{t('Should be at by now')}</dt>
          <dd>{g.state === 'not_started' ? '—' : money0(g.expectedByNow)}</dd>
        </div>
        <div>
          <dt>{t('Pace')}</dt>
          <dd>{g.pace === null ? '—' : `${g.pace}%`}</dd>
        </div>
        <div>
          <dt>{t('Needed per month')}</dt>
          <dd>{g.remaining ? money0(g.neededPerMonth) : '—'}</dd>
        </div>
        <div>
          <dt>{g.daysLeft >= 0 ? t('Days left') : t('Days late')}</dt>
          <dd>{Math.abs(g.daysLeft)}</dd>
        </div>
        {g.monthlyReservation > 0 && (
          <div>
            <dt>{t('Set aside monthly')}</dt>
            <dd>{money0(g.monthlyReservation)}</dd>
          </div>
        )}
      </dl>
      {g.state === 'behind' && (
        <div className="goal-fix" data-goal-fix>
          <b>{t('Behind schedule: two ways to get back on it')}</b>
          <div className="row">
            {g.monthlyReservation < g.neededPerMonth ? (
              <button onClick={() => fix({ monthlyReservation: g.neededPerMonth })} data-goal-fix-monthly>
                {rich('Set aside {amount} a month<small>and keep {date}</small>', {
                  small: (text) => <small>{text}</small>,
                  amount: money0(g.neededPerMonth),
                  date: dayYear(g.targetDate),
                })}
              </button>
            ) : (
              <span className="muted small">
                {t('You set aside {amount} a month, enough to make it by {date}.', {
                  amount: money0(g.monthlyReservation),
                  date: dayYear(g.targetDate),
                })}
              </span>
            )}
            {g.laterDate && (
              <button onClick={() => fix({ targetDate: g.laterDate! })} data-goal-fix-date>
                {rich('Move the date to {date}<small>and keep saving as you do</small>', {
                  small: (text) => <small>{text}</small>,
                  date: dayYear(g.laterDate),
                })}
              </button>
            )}
          </div>
        </div>
      )}
      <div className="row goal-actions">
        <label className="inline">
          €
          <input
            inputMode="decimal"
            placeholder={t('Amount')}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <button className="primary" disabled={!(euros(amount || '0') > 0)} onClick={() => move(1)}>
          {t('Add money')}
        </button>
        <button disabled={!(euros(amount || '0') > 0)} onClick={() => move(-1)}>
          {t('Take out')}
        </button>
        <span className="grow" />
        <button className="link" onClick={onEdit}>
          {t('Change')}
        </button>
        <button
          className="link"
          onClick={() =>
            confirm(t('Remove the goal "{goal}"?', { goal: g.name })) &&
            api(`/goals/${g.id}`, { method: 'DELETE' }).then(reload)
          }
        >
          {t('Remove')}
        </button>
      </div>
      {note && <p className="muted small">{note}</p>}
    </section>
  );
}

/** What a bill costs and how often, as one text. */
const CYCLE: Record<string, (amount: string) => string> = {
  quarterly: (amount) => t('{amount} every quarter', { amount }),
  half_yearly: (amount) => t('{amount} twice a year', { amount }),
  yearly: (amount) => t('{amount} once a year', { amount }),
};

/** Pay yourself first: the transfer to make when the income arrives, and what the next payday will ask. */
function Payday({ d, reload }: { d: SetAsideView; reload: () => void }) {
  const p = d.payday;
  const [error, setError] = useState('');
  const answer = (id: string, action: PaydayAnswer['action']) =>
    api(`/set-aside/payday/${id}`, { method: 'POST', body: { action } })
      .then(reload)
      .catch((e) => setError(e.message));
  const takeNeeded = (x: SetAsideView['goals'][number]) =>
    api(`/goals/${x.id}`, { method: 'PATCH', body: { monthlyReservation: x.neededPerMonth } })
      .then(reload)
      .catch((e) => setError(e.message));
  const open = p?.status === 'open';
  const tr = d.transfer;
  const busy = open && (tr?.status === 'requested' || tr?.status === 'accepted');
  const failed = open && tr && ['rejected', 'failed', 'expired'].includes(tr.status);
  // While the bank is at work, look again every few seconds: the outcome arrives by itself.
  useEffect(() => {
    if (!busy) return;
    const h = setInterval(reload, 5000);
    return () => clearInterval(h);
  }, [busy]);
  return (
    <section className={`card setaside ${open ? 'due' : ''}`} id="goals-payday">
      <div className="row between">
        <h2>{t('💸 Pay yourself first')}</h2>
        {open && <span className="status warn">{t('To do')}</span>}
      </div>
      {p && open ? (
        <>
          <p>
            {rich(
              'Your income of <b>{income}</b> came in on {date}. Move <b>{amount}</b> to your savings now, before the month starts spending it.',
              {
                b: (text) => <b>{text}</b>,
                income: money0(p.income),
                date: dayYear(p.payDate),
                amount: money(p.total),
              },
            )}
          </p>
          <table className="cards plain">
            <tbody>
              {p.plan.map((l) => (
                <tr key={l.goalId}>
                  <td>🎯 {l.name}</td>
                  <td className="right num">{money(l.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {tr && busy ? (
            <>
              <ol className="steps" aria-label={t('Progress of your transfer')}>
                <li className="done">{t('Asked')}</li>
                <li className={tr.status === 'accepted' ? 'done' : 'now'}>{t('Bank accepted')}</li>
                <li className={tr.status === 'accepted' ? 'now' : ''}>{t('Money moved')}</li>
              </ol>
              <p className="muted small">
                {tr.status === 'accepted'
                  ? t('Your bank accepted the transfer and is carrying it out.')
                  : t('We asked your bank to move it.')}{' '}
                {t(
                  'From {from} to {to}. You get the outcome here and as a nudge; if nothing is heard by {date} we tell you so.',
                  { from: tr.fromAccount ?? '', to: tr.toAccount ?? '', date: dayYear(tr.expiresOn) },
                )}
              </p>
            </>
          ) : (
            <>
              {tr && failed && (
                <p className="error" role="alert">
                  {t("The transfer didn't go through.")}{' '}
                  {tr.reason ??
                    (tr.status === 'expired'
                      ? t('Your bank did not answer in time.')
                      : t('Your bank refused it.'))}{' '}
                  {t('Nothing was moved.')}
                </p>
              )}
              <div className="row end wrap">
                <button onClick={() => answer(p.id, 'skip')}>{t('Skip this month')}</button>
                <button className={d.transferTo ? '' : 'primary'} onClick={() => answer(p.id, 'done')}>
                  {t('I moved it myself')}
                </button>
                {d.transferTo && (
                  <button className="primary" onClick={() => answer(p.id, 'transfer')}>
                    {failed ? t('Try again') : t('Move it for me')}
                  </button>
                )}
              </div>
              <p className="muted small">
                {d.transferTo ? (
                  <>
                    {t('"Move it for me" asks your bank to move it from {from} to {to}.', {
                      from: d.transferFrom ?? '',
                      to: d.transferTo,
                    })}{' '}
                  </>
                ) : null}
                {t(
                  '"I moved it myself" adds the amounts to your goals. A transfer of at least this amount to one of your own accounts ticks it off by itself.',
                )}
              </p>
            </>
          )}
        </>
      ) : (
        <>
          <p className="muted">
            {d.planTotal > 0
              ? rich(
                  'When your next income arrives (expected {date}) you get a nudge to move <b>{amount}</b> to your goals first: {plan}.',
                  {
                    b: (text) => <b>{text}</b>,
                    date: dayYear(d.nextIncome),
                    amount: money(d.planTotal),
                    plan: d.plan.map((l) => `${l.name} ${money0(l.amount)}`).join(' · '),
                  },
                )
              : t('Give a goal a monthly amount and you get a nudge on payday to move it before you spend.')}
            {p && p.status !== 'open' && (
              <>
                {' '}
                {p.status !== 'done'
                  ? t('Last payday ({date}): skipped.', { date: dayYear(p.payDate) })
                  : p.decidedBy !== 'transfer'
                    ? t('Last payday ({date}): {amount} moved.', { date: dayYear(p.payDate), amount: money(p.total) })
                    : tr?.status === 'executed' && tr.confirmedBy === 'result event'
                      ? t('Last payday ({date}): {amount} moved, confirmed by your bank.', {
                          date: dayYear(p.payDate),
                          amount: money(p.total),
                        })
                      : t('Last payday ({date}): {amount} moved, seen in your transactions.', {
                          date: dayYear(p.payDate),
                          amount: money(p.total),
                        })}
              </>
            )}
          </p>
          {d.goals
            .filter((x) => x.monthly !== x.neededPerMonth)
            .map((x) => (
              <div className="row between suggest" key={x.id}>
                <span>
                  {x.monthly
                    ? t('🎯 {goal}: {monthly} a month now; {needed} gets you there in time', {
                        goal: x.name,
                        monthly: money0(x.monthly),
                        needed: money0(x.neededPerMonth),
                      })
                    : t('🎯 {goal}: no monthly amount yet; {needed} gets you there in time', {
                        goal: x.name,
                        needed: money0(x.neededPerMonth),
                      })}
                </span>
                <button onClick={() => takeNeeded(x)}>{t('Use {amount}', { amount: money0(x.neededPerMonth) })}</button>
              </div>
            ))}
        </>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}

/** Bill smoothing: quarterly to yearly bills build up a reserve inside free to spend. */
function BillPot({ d, reload }: { d: SetAsideView; reload: () => void }) {
  const b = d.bills;
  const toggle = () => api('/set-aside', { method: 'PATCH', body: { smoothBills: !b.smoothing } }).then(reload);
  return (
    <section className="card setaside">
      <div className="row between">
        <h2>
          {t('🧾 Smooth your yearly bills')} <Term id="set-aside" />
        </h2>
        <button
          className={`switch ${b.smoothing ? 'on' : ''}`}
          role="switch"
          aria-checked={b.smoothing}
          title={b.smoothing ? t('Switch off') : t('Switch on')}
          onClick={toggle}
        >
          <i />
        </button>
      </div>
      {!b.items.length ? (
        <p className="muted">
          {t(
            'No quarterly, half-yearly or yearly bills found yet. They appear here once they are recognised under Recurring.',
          )}
        </p>
      ) : (
        <>
          <p className="muted">
            {b.smoothing
              ? rich(
                  'Free to spend keeps <b>{reserved}</b> apart for bills that are not due yet, growing by about {monthly} a month. When a bill lands, the money is already there.',
                  { b: (text) => <b>{text}</b>, reserved: money(b.reserved), monthly: money0(b.monthly) },
                )
              : rich(
                  'Your yearly bills come to <b>{monthly} a month</b>. Switch this on and free to spend sets that aside bit by bit ({amount} by today), so a big bill does not empty the month it lands in.',
                  { b: (text) => <b>{text}</b>, monthly: money0(b.monthly), amount: money(b.shouldHold) },
                )}
          </p>
          <table className="cards plain">
            <tbody>
              {b.items.map((x) => (
                <tr key={x.id}>
                  <td>
                    <b>{x.name}</b>
                    <div className="muted small">
                      {CYCLE[x.cadence]?.(money0(x.amount)) ?? money0(x.amount)}
                      {x.next ? ` · ${t('next {date}', { date: dayYear(x.next) })}` : ''}
                    </div>
                  </td>
                  <td className="right">
                    <span className="num">{money0(x.monthly)}</span>
                    <div className="muted small">{t('a month')}</div>
                  </td>
                  <td className="right">
                    <span className="num">{x.dueThisPeriod ? money0(x.amount) : money0(x.reserve)}</span>
                    <div className="muted small">{x.dueThisPeriod ? t('due before payday') : t('put by now')}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

export function Goals() {
  const { data, error, reload } = useData<GoalList>('/goals');
  const categories = useData<CategoryView[]>('/categories');
  const aside = useData<SetAsideView>('/set-aside');
  const [form, setForm] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  if (!data) return <p className={error ? 'error' : 'muted'}>{error ?? t('Loading…')}</p>;
  const done = () => {
    setForm(null);
    reload();
    aside.reload();
    setTick((n) => n + 1);
  };
  const total = data.goals.reduce((a, g) => a + g.balance, 0);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t('Goals')}</h1>
          <p className="muted">
            {t(
              'Save towards something with a target and a date, move the money on payday, and spread your big bills over the year.',
            )}
          </p>
        </div>
        <div className="row">
          <button className="primary" onClick={() => setForm('new')}>
            {t('+ New goal')}
          </button>
        </div>
      </div>
      <Arranged
        page="goals"
        parts={{
          measures: <Measures screen="goals" />,
          lifeevents: (
            <LifeEvents
              tick={tick}
              onGoalsChanged={() => {
                reload();
                aside.reload();
              }}
            />
          ),
          setaside: aside.data && (
            <div className="grid2 goals">
              <Payday d={aside.data} reload={done} />
              <BillPot d={aside.data} reload={done} />
            </div>
          ),
          goals: (
            <>
              {form === 'new' && <GoalForm categories={categories.data ?? []} onDone={done} />}
              {!data.goals.length && form !== 'new' && (
                <section className="card">
                  <Empty art="savings-goals">
                    {t(
                      'No goals yet. Add one and you get a nudge at 25, 50, 75 and 100% — and a heads-up when you fall behind.',
                    )}
                  </Empty>
                </section>
              )}
              {data.goals.length > 1 && (
                <p className="muted">
                  {t('{amount} saved across {n} goals.', { amount: money(total), n: data.goals.length })}
                </p>
              )}
              <div className="grid2 goals">
                {data.goals.map((g) =>
                  form === g.id ? (
                    <GoalForm key={g.id} goal={g} categories={categories.data ?? []} onDone={done} />
                  ) : (
                    <GoalCard
                      key={g.id}
                      g={g}
                      milestones={data.milestones}
                      onEdit={() => setForm(g.id)}
                      reload={done}
                    />
                  ),
                )}
              </div>
              {data.goals.length > 0 && (
                <p className="muted small">
                  {rich(
                    'Nudges for goals: a message at every milestone, and one when your pace drops below {pct}% of schedule. Change the wording or the limits under <a>Nudges</a>; the number behind it is the calculation <calc>Savings pace</calc>.',
                    {
                      pct: data.onTrackFrom,
                      a: (text) => <a href="#nudges/rules">{text}</a>,
                      calc: (text) => <a href="#calculations">{text}</a>,
                    },
                  )}
                </p>
              )}
            </>
          ),
          pots: (
            <PotsCard
              tick={tick}
              onGoalsChanged={() => {
                reload();
                aside.reload();
              }}
            />
          ),
          challenges: <ChallengesCard />,
        }}
      />
    </>
  );
}
