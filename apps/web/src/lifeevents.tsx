import { useEffect, useState } from 'react';
import type { LifeEventKind, LifeEventList, LifeEventView, PlanChangeView, PlanGoalView } from '@patpfm/api-contract';
import { addMonthsTo, api, money0, todayIs } from './api';
import { AfterBuying, HomePurchase } from './homebuy';
import { useData } from './usedata';

const dateYear = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
const euros = (v: string) => Math.round(Number(String(v).replace(',', '.')) * 100);
/** Cents as euros to type in: whole euros without decimals, otherwise with two. */
const typed = (cents: number) => (cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100));

/** How far away a planned day is, in words. */
function until(on: string) {
  const t = todayIs();
  let months = 0;
  while (addMonthsTo(t, months + 1) <= on) months++;
  if (months >= 24) return `in ${Math.floor(months / 12)} years`;
  if (months >= 1) return `in ${months} month${months > 1 ? 's' : ''}`;
  const days = Math.round((Date.parse(`${on}T00:00:00Z`) - Date.parse(`${t}T00:00:00Z`)) / 86_400_000);
  return days === 1 ? 'tomorrow' : `in ${days} days`;
}

/** A point of the plan to save for: the goal made for it, or the example amount to start one with. */
function SaveFor({ e, g, onChange }: { e: LifeEventView; g: PlanGoalView; onChange: () => void }) {
  const [amount, setAmount] = useState(typed(g.amount));
  useEffect(() => setAmount(typed(g.amount)), [g.amount]);
  const [error, setError] = useState('');
  const start = () =>
    api('/goals', {
      method: 'POST',
      body: {
        name: g.name,
        categoryId: g.categoryId,
        targetAmount: euros(amount || '0'),
        targetDate: g.targetDate,
        lifeEventId: e.id,
        planKey: g.key,
      },
    })
      .then(onChange)
      .catch((x) => setError(x.message));
  return (
    <li className="plan-goal" data-plan-goal={g.key}>
      <div>
        <b>{g.name}</b>
        <div className="muted small">{g.why}</div>
      </div>
      {g.goal ? (
        <div className="plan-goal-saved" data-plan-goal-saved>
          <div className="small">
            {money0(g.goal.balance)} of {money0(g.goal.target)} saved
          </div>
          <div className="plan-bar" aria-hidden>
            <span style={{ width: `${Math.min(100, g.goal.progress)}%` }} />
          </div>
        </div>
      ) : (
        <form
          className="plan-goal-start"
          onSubmit={(ev) => {
            ev.preventDefault();
            start();
          }}
        >
          <label className="small">
            €
            <input
              inputMode="decimal"
              value={amount}
              aria-label={`Amount to save for ${g.name}`}
              onChange={(ev) => setAmount(ev.target.value)}
            />
          </label>
          <button data-plan-save>Save for it</button>
          {error && <span className="error small">{error}</span>}
        </form>
      )}
    </li>
  );
}

/**
 * A change every month (or quarter) from the event on: what it is, from when, and its amount, which
 * the user sets to their own. Counted in the year ahead on Outlook while its first day is still to come.
 */
function MonthlyChange({ c, onSave }: { c: PlanChangeView; onSave: (key: string, cents: number) => Promise<unknown> }) {
  const [amount, setAmount] = useState(typed(Math.abs(c.amount)));
  useEffect(() => setAmount(typed(Math.abs(c.amount))), [c.amount]);
  const changed = euros(amount || '0') !== Math.abs(c.amount);
  const per = c.every === 3 ? 'a quarter' : 'a month';
  return (
    <li className="plan-goal plan-change" data-plan-change={c.key}>
      <div>
        <b>{c.name}</b>{' '}
        <span className={`small ${c.way === 'in' ? 'pos' : ''}`}>
          {c.amount === 0 ? 'not counted' : `${c.way === 'in' ? '+' : '−'}${money0(Math.abs(c.amount))} ${per}`}
        </span>
        <div className="muted small">
          {c.ahead ? `From ${dateYear(c.from)}. ` : `Started on ${dateYear(c.from)}: your own payments show it now. `}
          {c.why}
        </div>
      </div>
      <form
        className="plan-goal-start"
        onSubmit={(ev) => {
          ev.preventDefault();
          onSave(c.key, euros(amount || '0'));
        }}
      >
        <label className="small">
          {c.way === 'in' ? '+' : '−'}€
          <input
            inputMode="decimal"
            value={amount}
            aria-label={`${c.name}, ${c.way === 'in' ? 'more left' : 'more going out'} ${per}`}
            onChange={(ev) => setAmount(ev.target.value)}
          />
        </label>
        {changed && <button data-plan-change-save>Save</button>}
      </form>
    </li>
  );
}

function LifeEvent({ e, onChange }: { e: LifeEventView; onChange: () => void }) {
  const [moving, setMoving] = useState(false);
  const [on, setOn] = useState(e.on);
  const [error, setError] = useState('');
  const change = (body: Record<string, unknown>) =>
    api(`/life-events/${e.id}`, { method: 'PATCH', body })
      .then(() => (setMoving(false), onChange()))
      .catch((x) => setError(x.message));
  const tick = (key: string, done: boolean) =>
    change({ done: e.checks.filter((k) => (k.key === key ? done : k.done)).map((k) => k.key) });
  const remove = () =>
    api(`/life-events/${e.id}`, { method: 'DELETE' })
      .then(onChange)
      .catch((x) => setError(x.message));
  const saved = e.goals.filter((g) => g.goal).length;
  const arranged = e.checks.filter((k) => k.done).length;
  return (
    <article className={`life-event ${e.planned ? 'planned' : ''}`} id={`goals-${e.id}`} data-life-event={e.kind}>
      <div className="row between life-event-head">
        <h3>
          <span aria-hidden>{e.icon}</span> {e.label}{' '}
          <span className="muted small">
            · {dateYear(e.on)}
            {e.planned && ` (${until(e.on)})`}
          </span>
        </h3>
        <div className="row">
          <button className="link small" onClick={() => setMoving(!moving)} data-life-move>
            Change day
          </button>
          <button className="link small" onClick={remove} aria-label={`Remove ${e.label}`} data-life-remove>
            Remove
          </button>
        </div>
      </div>
      {moving && (
        <form
          className="row life-move"
          onSubmit={(ev) => {
            ev.preventDefault();
            change({ on });
          }}
        >
          <input type="date" value={on} onChange={(ev) => setOn(ev.target.value)} required />
          <button className="primary">Save</button>
        </form>
      )}
      {e.kind === 'home_bought' && e.state === 'confirmed' && <AfterBuying e={e} />}
      <details open={e.planned}>
        <summary>
          The plan{' '}
          <span className="muted small">
            · {saved} of {e.goals.length} saved for, {arranged} of {e.checks.length} arranged
          </span>
        </summary>
        {e.kind === 'home_bought' && e.state === 'confirmed' && <HomePurchase e={e} onChange={onChange} />}
        <h4>Save for</h4>
        <ul className="plain-list plan-goals">
          {e.goals.map((g) => (
            <SaveFor key={g.key} e={e} g={g} onChange={onChange} />
          ))}
        </ul>
        {e.changes.length > 0 && (
          <>
            <h4>
              Every month{' '}
              <a className="small" href="#outlook" data-plan-year>
                See the year ahead ›
              </a>
            </h4>
            <ul className="plain-list plan-goals">
              {e.changes.map((c) => (
                <MonthlyChange key={c.key} c={c} onSave={(key, cents) => change({ changes: { [key]: cents } })} />
              ))}
            </ul>
          </>
        )}
        <h4>Arrange</h4>
        <ul className="plain-list plan-checks">
          {e.checks.map((k) => (
            <li key={k.key}>
              <label>
                <input
                  type="checkbox"
                  checked={k.done}
                  onChange={(ev) => tick(k.key, ev.target.checked)}
                  data-plan-check={k.key}
                />
                <span>
                  {k.text}
                  {k.href && (
                    <>
                      {' '}
                      <a href={k.href}>Go ›</a>
                    </>
                  )}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </details>
      {error && <p className="error">{error}</p>}
    </article>
  );
}

/**
 * Life events on Goals: what is coming or happened, such as moving in together, buying a home, a
 * wedding or a baby, each with a plan of what to save for and what to arrange. Also the app's
 * question when the bank data shows signs of a bought home, which leads into adding the mortgage.
 */
export function LifeEvents({ tick, onGoalsChanged }: { tick: number; onGoalsChanged: () => void }) {
  const { data, reload } = useData<LifeEventList>('/life-events');
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<LifeEventKind | ''>('');
  const [on, setOn] = useState(() => addMonthsTo(todayIs(), 6));
  const [error, setError] = useState('');
  useEffect(() => {
    if (tick) reload();
  }, [tick, reload]);
  if (!data) return null;
  const changed = () => {
    reload();
    onGoalsChanged();
  };
  const asked = data.events.filter((e) => e.state === 'asked');
  const told = data.events.filter((e) => e.state === 'confirmed');
  const answer = (id: string, state: 'confirmed' | 'dismissed') =>
    api(`/life-events/${id}`, { method: 'PATCH', body: { state } })
      .then(() => {
        if (state === 'confirmed') {
          window.dispatchEvent(new Event('products-changed'));
          location.hash = '#mortgage';
        } else reload();
      })
      .catch((x) => setError(x.message));
  const add = () =>
    api('/life-events', { method: 'POST', body: { kind, on } })
      .then(() => {
        setAdding(false);
        setKind('');
        reload();
      })
      .catch((x) => setError(x.message));
  const chosen = data.kinds.find((k) => k.kind === kind);
  return (
    <section className="card life-events" data-life-events>
      <div className="row between">
        <h2>Life events</h2>
        {!adding && (
          <button onClick={() => setAdding(true)} data-life-add>
            + Add a life event
          </button>
        )}
      </div>
      <p className="muted small">
        Plan for what is coming. For each life event the app suggests what to save for and what to arrange; the amounts
        are examples to change.
      </p>
      {asked.map((e) => (
        <div key={e.id} className="life-ask" id={`goals-${e.id}`} data-life-ask={e.kind}>
          <h3>🏡 Did you buy a home?</h3>
          <p>
            {e.evidence} If you did, add your mortgage: the app then shows what is left to repay and warns you before
            your payment changes.
          </p>
          <div className="row">
            <button className="primary" data-life-yes onClick={() => answer(e.id, 'confirmed')}>
              Yes, add my mortgage
            </button>
            <button data-life-no onClick={() => answer(e.id, 'dismissed')}>
              No
            </button>
          </div>
        </div>
      ))}
      {adding && (
        <form
          className="life-tell"
          onSubmit={(ev) => {
            ev.preventDefault();
            add();
          }}
        >
          <div className="life-kinds" role="radiogroup" aria-label="Life event">
            {data.kinds.map((k) => (
              <button
                key={k.kind}
                type="button"
                role="radio"
                aria-checked={k.kind === kind}
                className={`life-kind ${k.kind === kind ? 'on' : ''}`}
                onClick={() => setKind(k.kind)}
                data-life-kind={k.kind}
              >
                <span aria-hidden>{k.icon}</span> {k.planned}
              </button>
            ))}
          </div>
          {chosen && (
            <label>
              When? <span className="muted small">(planned, or when it happened)</span>
              <input type="date" value={on} onChange={(ev) => setOn(ev.target.value)} required />
            </label>
          )}
          <div className="row">
            <button className="primary" disabled={!kind} data-life-save>
              Add
            </button>
            <button type="button" onClick={() => (setAdding(false), setKind(''))}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {told.map((e) => (
        <LifeEvent key={e.id} e={e} onChange={changed} />
      ))}
      {!told.length && !asked.length && !adding && (
        <p className="small" data-life-empty>
          Moving in together, buying a home, getting married or a baby on the way? Add it and see what to plan for.
        </p>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
