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

const STATE: Record<GoalView['state'], [string, string]> = {
  reached: ['Reached 🎉', 'good'],
  ahead: ['Ahead of schedule', 'good'],
  on_track: ['On track', 'good'],
  behind: ['Behind schedule', 'warn'],
  overdue: ['Past the target date', 'warn'],
  not_started: ['Starts later', ''],
};
const euros = (v: string) => Math.round(Number(String(v).replace(',', '.')) * 100);
const dayYear = (s: string) =>
  new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', {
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
      <h2>{goal ? `Change ${goal.name}` : 'New savings goal'}</h2>
      <div className="fields">
        <label>
          Name
          <input
            autoFocus
            value={f.name}
            maxLength={80}
            placeholder="e.g. Summer trip"
            onChange={(e) => set({ name: e.target.value })}
          />
        </label>
        <label>
          Category <span className="muted">(optional)</span>
          <select value={f.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>
            <option value="">None</option>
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
          Target amount in €
          <input
            inputMode="decimal"
            value={f.target}
            placeholder="1500"
            onChange={(e) => set({ target: e.target.value })}
          />
        </label>
        <label>
          Saved so far in €
          <input
            inputMode="decimal"
            value={f.balance}
            placeholder="0"
            onChange={(e) => set({ balance: e.target.value })}
          />
        </label>
        <label>
          Start date
          <input type="date" value={f.startDate} onChange={(e) => set({ startDate: e.target.value })} />
        </label>
        <label>
          Target date
          <input type="date" value={f.targetDate} onChange={(e) => set({ targetDate: e.target.value })} />
        </label>
        <label className="span2">
          Set aside each month in €{' '}
          <span className="muted">(optional: this amount is kept out of your free to spend)</span>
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
        <button onClick={onDone}>Cancel</button>
        <button className="primary" disabled={!f.name.trim() || !(body.targetAmount > 0)} onClick={save}>
          {goal ? 'Save' : 'Add goal'}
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
        setNote(r.nudges ? 'Milestone reached: see your nudges 🔔' : '');
        reload();
      })
      .catch((e) => setNote(e.message));
  const fix = (body: { monthlyReservation: number } | { targetDate: string }) =>
    api(`/goals/${g.id}`, { method: 'PATCH', body })
      .then(() => {
        setNote(
          'monthlyReservation' in body ? 'Set aside: it is part of your payday plan from now on.' : 'Date moved.',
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
          of {money0(g.target)} · {Math.floor(g.progress)}%
        </span>
      </div>
      <div
        className="meter"
        role="img"
        aria-label={`${Math.floor(g.progress)}% saved; by now ${Math.round(expected)}% would be on schedule`}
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
            title={`On schedule you would have ${money0(g.expectedByNow)} by now`}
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
          <dt>Still to save</dt>
          <dd>{money0(g.remaining)}</dd>
        </div>
        <div>
          <dt>Should be at by now</dt>
          <dd>{g.state === 'not_started' ? '—' : money0(g.expectedByNow)}</dd>
        </div>
        <div>
          <dt>Pace</dt>
          <dd>{g.pace === null ? '—' : `${g.pace}%`}</dd>
        </div>
        <div>
          <dt>Needed per month</dt>
          <dd>{g.remaining ? money0(g.neededPerMonth) : '—'}</dd>
        </div>
        <div>
          <dt>{g.daysLeft >= 0 ? 'Days left' : 'Days late'}</dt>
          <dd>{Math.abs(g.daysLeft)}</dd>
        </div>
        {g.monthlyReservation > 0 && (
          <div>
            <dt>Set aside monthly</dt>
            <dd>{money0(g.monthlyReservation)}</dd>
          </div>
        )}
      </dl>
      {g.state === 'behind' && (
        <div className="goal-fix" data-goal-fix>
          <b>Behind schedule: two ways to get back on it</b>
          <div className="row">
            {g.monthlyReservation < g.neededPerMonth ? (
              <button onClick={() => fix({ monthlyReservation: g.neededPerMonth })} data-goal-fix-monthly>
                Set aside {money0(g.neededPerMonth)} a month
                <small>and keep {dayYear(g.targetDate)}</small>
              </button>
            ) : (
              <span className="muted small">
                You set aside {money0(g.monthlyReservation)} a month, enough to make it by {dayYear(g.targetDate)}.
              </span>
            )}
            {g.laterDate && (
              <button onClick={() => fix({ targetDate: g.laterDate! })} data-goal-fix-date>
                Move the date to {dayYear(g.laterDate)}
                <small>and keep saving as you do</small>
              </button>
            )}
          </div>
        </div>
      )}
      <div className="row goal-actions">
        <label className="inline">
          €<input inputMode="decimal" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <button className="primary" disabled={!(euros(amount || '0') > 0)} onClick={() => move(1)}>
          Add money
        </button>
        <button disabled={!(euros(amount || '0') > 0)} onClick={() => move(-1)}>
          Take out
        </button>
        <span className="grow" />
        <button className="link" onClick={onEdit}>
          Change
        </button>
        <button
          className="link"
          onClick={() =>
            confirm(`Remove the goal "${g.name}"?`) && api(`/goals/${g.id}`, { method: 'DELETE' }).then(reload)
          }
        >
          Remove
        </button>
      </div>
      {note && <p className="muted small">{note}</p>}
    </section>
  );
}

const CYCLE: Record<string, string> = {
  quarterly: 'every quarter',
  half_yearly: 'twice a year',
  yearly: 'once a year',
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
  const t = d.transfer;
  const busy = open && (t?.status === 'requested' || t?.status === 'accepted');
  const failed = open && t && ['rejected', 'failed', 'expired'].includes(t.status);
  // While the bank is at work, look again every few seconds: the outcome arrives by itself.
  useEffect(() => {
    if (!busy) return;
    const h = setInterval(reload, 5000);
    return () => clearInterval(h);
  }, [busy]);
  return (
    <section className={`card setaside ${open ? 'due' : ''}`} id="goals-payday">
      <div className="row between">
        <h2>💸 Pay yourself first</h2>
        {open && <span className="status warn">To do</span>}
      </div>
      {p && open ? (
        <>
          <p>
            Your income of <b>{money0(p.income)}</b> came in on {dayYear(p.payDate)}. Move <b>{money(p.total)}</b> to
            your savings now, before the month starts spending it.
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
          {t && busy ? (
            <>
              <ol className="steps" aria-label="Progress of your transfer">
                <li className="done">Asked</li>
                <li className={t.status === 'accepted' ? 'done' : 'now'}>Bank accepted</li>
                <li className={t.status === 'accepted' ? 'now' : ''}>Money moved</li>
              </ol>
              <p className="muted small">
                {t.status === 'accepted'
                  ? 'Your bank accepted the transfer and is carrying it out.'
                  : 'We asked your bank to move it.'}{' '}
                From {t.fromAccount} to {t.toAccount}. You get the outcome here and as a nudge; if nothing is heard by{' '}
                {dayYear(t.expiresOn)} we tell you so.
              </p>
            </>
          ) : (
            <>
              {t && failed && (
                <p className="error" role="alert">
                  The transfer didn't go through.{' '}
                  {t.reason ?? (t.status === 'expired' ? 'Your bank did not answer in time.' : 'Your bank refused it.')}{' '}
                  Nothing was moved.
                </p>
              )}
              <div className="row end wrap">
                <button onClick={() => answer(p.id, 'skip')}>Skip this month</button>
                <button className={d.transferTo ? '' : 'primary'} onClick={() => answer(p.id, 'done')}>
                  I moved it myself
                </button>
                {d.transferTo && (
                  <button className="primary" onClick={() => answer(p.id, 'transfer')}>
                    {failed ? 'Try again' : 'Move it for me'}
                  </button>
                )}
              </div>
              <p className="muted small">
                {d.transferTo ? (
                  <>
                    "Move it for me" asks your bank to move it from {d.transferFrom} to {d.transferTo}.{' '}
                  </>
                ) : null}
                "I moved it myself" adds the amounts to your goals. A transfer of at least this amount to one of your
                own accounts ticks it off by itself.
              </p>
            </>
          )}
        </>
      ) : (
        <>
          <p className="muted">
            {d.planTotal > 0 ? (
              <>
                When your next income arrives (expected {dayYear(d.nextIncome)}) you get a nudge to move{' '}
                <b>{money(d.planTotal)}</b> to your goals first:{' '}
                {d.plan.map((l) => `${l.name} ${money0(l.amount)}`).join(' · ')}.
              </>
            ) : (
              'Give a goal a monthly amount and you get a nudge on payday to move it before you spend.'
            )}
            {p && p.status !== 'open' && (
              <>
                {' '}
                Last payday ({dayYear(p.payDate)}):{' '}
                {p.status === 'done'
                  ? `${money(p.total)} moved${p.decidedBy === 'transfer' ? (t?.status === 'executed' && t.confirmedBy === 'result event' ? ', confirmed by your bank' : ', seen in your transactions') : ''}`
                  : 'skipped'}
                .
              </>
            )}
          </p>
          {d.goals
            .filter((x) => x.monthly !== x.neededPerMonth)
            .map((x) => (
              <div className="row between suggest" key={x.id}>
                <span>
                  🎯 {x.name}: {x.monthly ? `${money0(x.monthly)} a month now` : 'no monthly amount yet'};{' '}
                  {money0(x.neededPerMonth)} gets you there in time
                </span>
                <button onClick={() => takeNeeded(x)}>Use {money0(x.neededPerMonth)}</button>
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
          🧾 Smooth your yearly bills <Term id="set-aside" />
        </h2>
        <button
          className={`switch ${b.smoothing ? 'on' : ''}`}
          role="switch"
          aria-checked={b.smoothing}
          title={b.smoothing ? 'Switch off' : 'Switch on'}
          onClick={toggle}
        >
          <i />
        </button>
      </div>
      {!b.items.length ? (
        <p className="muted">
          No quarterly, half-yearly or yearly bills found yet. They appear here once they are recognised under
          Recurring.
        </p>
      ) : (
        <>
          <p className="muted">
            {b.smoothing ? (
              <>
                Free to spend keeps <b>{money(b.reserved)}</b> apart for bills that are not due yet, growing by about{' '}
                {money0(b.monthly)} a month. When a bill lands, the money is already there.
              </>
            ) : (
              <>
                Your yearly bills come to <b>{money0(b.monthly)} a month</b>. Switch this on and free to spend sets that
                aside bit by bit ({money(b.shouldHold)} by today), so a big bill does not empty the month it lands in.
              </>
            )}
          </p>
          <table className="cards plain">
            <tbody>
              {b.items.map((x) => (
                <tr key={x.id}>
                  <td>
                    <b>{x.name}</b>
                    <div className="muted small">
                      {money0(x.amount)} {CYCLE[x.cadence]}
                      {x.next ? ` · next ${dayYear(x.next)}` : ''}
                    </div>
                  </td>
                  <td className="right">
                    <span className="num">{money0(x.monthly)}</span>
                    <div className="muted small">a month</div>
                  </td>
                  <td className="right">
                    <span className="num">{x.dueThisPeriod ? money0(x.amount) : money0(x.reserve)}</span>
                    <div className="muted small">{x.dueThisPeriod ? 'due before payday' : 'put by now'}</div>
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
  if (!data) return <p className={error ? 'error' : 'muted'}>{error ?? 'Loading…'}</p>;
  const done = () => {
    setForm(null);
    reload();
    aside.reload();
    setTick((t) => t + 1);
  };
  const total = data.goals.reduce((a, g) => a + g.balance, 0);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Goals</h1>
          <p className="muted">
            Save towards something with a target and a date, move the money on payday, and spread your big bills over
            the year.
          </p>
        </div>
        <div className="row">
          <button className="primary" onClick={() => setForm('new')}>
            + New goal
          </button>
        </div>
      </div>
      <Measures screen="goals" />
      <LifeEvents
        tick={tick}
        onGoalsChanged={() => {
          reload();
          aside.reload();
        }}
      />
      {aside.data && (
        <div className="grid2 goals">
          <Payday d={aside.data} reload={done} />
          <BillPot d={aside.data} reload={done} />
        </div>
      )}
      {form === 'new' && <GoalForm categories={categories.data ?? []} onDone={done} />}
      {!data.goals.length && form !== 'new' && (
        <section className="card">
          <Empty art="savings-goals">
            No goals yet. Add one and you get a nudge at 25, 50, 75 and 100% — and a heads-up when you fall behind.
          </Empty>
        </section>
      )}
      {data.goals.length > 1 && (
        <p className="muted">
          {money(total)} saved across {data.goals.length} goals.
        </p>
      )}
      <div className="grid2 goals">
        {data.goals.map((g) =>
          form === g.id ? (
            <GoalForm key={g.id} goal={g} categories={categories.data ?? []} onDone={done} />
          ) : (
            <GoalCard key={g.id} g={g} milestones={data.milestones} onEdit={() => setForm(g.id)} reload={done} />
          ),
        )}
      </div>
      {data.goals.length > 0 && (
        <p className="muted small">
          Nudges for goals: a message at every milestone, and one when your pace drops below {data.onTrackFrom}% of
          schedule. Change the wording or the limits under <a href="#nudges/rules">Nudges</a>; the number behind it is
          the calculation <a href="#calculations">Savings pace</a>.
        </p>
      )}
      <PotsCard
        tick={tick}
        onGoalsChanged={() => {
          reload();
          aside.reload();
        }}
      />
      <ChallengesCard />
    </>
  );
}
