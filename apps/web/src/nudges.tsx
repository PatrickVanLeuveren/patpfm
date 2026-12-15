import { useEffect, useState } from 'react';
import type {
  NudgeAction,
  NudgeInbox,
  NudgeView,
  RuleCheck,
  RuleOffer,
  RuleOptions,
  RuleTry,
  RuleView,
} from '@patpfm/api-contract';
import { api } from './api';
import { noteActed, nudgeHref } from './paylink';
import { useData } from './usedata';
import { AdminNote } from './adminmark';
import { Art, Empty, nudgeArt } from './art';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1
    ? 'just now'
    : m < 60
      ? `${m} min ago`
      : m < 1440
        ? `${Math.round(m / 60)} h ago`
        : new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
/** A rule as the form holds it while it is written: fields can be half filled in. */
interface Trigger {
  type: 'event' | 'schedule';
  event?: string;
  every?: 'day' | 'week' | 'month';
  weekday?: number;
  dayOfMonth?: number;
}
type Check = Omit<RuleCheck, 'value'> & { value?: number | '' };
interface Draft {
  name: string;
  trigger: Trigger;
  condition: { match: 'all' | 'any'; checks: Check[] } | null;
  message: { title: string; body: string };
  firingMode: 'edge' | 'level';
  cooldownDays: number | string;
  offer: RuleOffer;
}
/** The calculations a condition can use. */
interface Catalog {
  calculations: { id: string; name: string; type: string }[];
}
type Tried = Partial<RuleTry> & { empty?: boolean; error?: string | null };

const BLANK: Draft = {
  name: '',
  trigger: { type: 'schedule', every: 'day' },
  condition: null,
  message: { title: '', body: '' },
  firingMode: 'edge',
  cooldownDays: 1,
  offer: { offer: 'event' },
};

/** What a button opens at, on a screen where it opens at what the nudge is about. */
const ABOUT: Record<string, string> = {
  recurring: 'the payment it is about',
  goals: 'the goal or life event it is about',
  mortgage: 'the loan part it is about',
};

/** Where a button goes, in words: "Goals › Payday", "Mortgage, at the loan part it is about". */
function whereTo(a: { screen?: string; item?: string }, screens: RuleOptions['screens']) {
  const s = screens.find((x) => x.screen === a.screen);
  const part = s?.parts.find((p) => p.item === a.item)?.name;
  const about = a.item && !part ? ABOUT[a.screen ?? ''] : undefined;
  return `${s?.name ?? a.screen ?? ''}${part ? ` › ${part}` : about ? `, at ${about}` : ''}`;
}

/** The buttons of a nudge as they look, without doing anything: for the preview. */
function Buttons({ actions }: { actions: NudgeAction[] }) {
  return (
    <div className="row nudge-actions">
      {actions.map((a, i) => (
        <span key={i} className={`button small ${i === 0 ? 'primary' : ''}`}>
          {a.label}
        </span>
      ))}
    </div>
  );
}

function when(t: Trigger, events: Record<string, string>) {
  if (t.type === 'event') return events[t.event ?? ''] ?? t.event;
  return t.every === 'day'
    ? 'Every day'
    : t.every === 'week'
      ? `Every ${DAYS[(t.weekday ?? 1) - 1]}`
      : `Day ${t.dayOfMonth} of each month`;
}

function RuleForm({ id }: { id: string }) {
  const isNew = id === 'new';
  const optionsData = useData<RuleOptions>('/nudge-rules/options');
  const calcsData = useData<Catalog>('/calculations/catalog');
  const [rule, setRule] = useState<Draft | null>(isNew ? BLANK : null);
  const [test, setTest] = useState<Tried | null>(null);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!isNew)
      api<RuleView>(`/nudge-rules/${id}`)
        .then(setRule)
        .catch((e) => setMessage(e.message));
  }, [id]);

  const body = rule && {
    name: rule.name,
    trigger: rule.trigger,
    condition: rule.condition,
    message: rule.message,
    firingMode: rule.firingMode,
    cooldownDays: Number(rule.cooldownDays),
    offer: rule.offer,
  };
  const key = JSON.stringify(body);
  // Live check against today's numbers: would it fire now, and what would it say?
  useEffect(() => {
    if (!rule || !body) return;
    if (!rule.message.title.trim()) return setTest({ empty: true });
    const t = setTimeout(
      () =>
        api<RuleTry>('/nudge-rules/test', {
          method: 'POST',
          body: { ...body, name: body.name || 'x', message: { ...body.message, title: body.message.title || ' ' } },
        })
          .then(setTest)
          .catch((e) => setTest({ error: e.message })),
      250,
    );
    return () => clearTimeout(t);
  }, [key]);

  if (!rule || !body || !optionsData.data || !calcsData.data)
    return <p className={message ? 'error' : 'muted'}>{message || 'Loading…'}</p>;
  const opts = optionsData.data,
    calculations = calcsData.data.calculations;
  const set = (patch: Partial<Draft>) => {
    setRule({ ...rule, ...patch });
    setMessage('');
  };
  const calcOf = (id?: string) => calculations.find((c) => c.id === id);
  const checks = rule.condition?.checks ?? [];
  const setChecks = (list: Check[], match = rule.condition?.match ?? 'all') =>
    set({ condition: list.length ? { match, checks: list } : null });
  const setCheck = (i: number, patch: Partial<Check>) =>
    setChecks(checks.map((k, n) => (n === i ? { ...k, ...patch } : k)));
  const fresh = (cid: string, old: Partial<Check> = {}): Check =>
    calcOf(cid)?.type === 'boolean'
      ? { calculation: cid }
      : {
          calculation: cid,
          op: old.op ?? 'lt',
          value: old.compareTo ? undefined : (old.value ?? 0),
          compareTo: old.compareTo,
        };
  const firstCalc = calculations[0]?.id;
  const trig = rule.trigger.type === 'event' ? rule.trigger.event : rule.trigger.every;
  const goalRule = rule.trigger.type === 'event' && opts.goalEvents.includes(rule.trigger.event ?? '');
  const pickTrigger = (v: string) =>
    set({
      trigger:
        v in opts.events
          ? { type: 'event', event: v }
          : {
              type: 'schedule',
              every: v as Trigger['every'],
              ...(v === 'week' ? { weekday: 1 } : v === 'month' ? { dayOfMonth: 1 } : {}),
            },
    });
  const save = () =>
    (isNew ? api('/nudge-rules', { method: 'POST', body }) : api(`/nudge-rules/${id}`, { method: 'PUT', body }))
      .then(() => (location.hash = 'nudges/rules'))
      .catch((e) => setMessage(e.message));
  const del = () =>
    confirm(`Delete "${rule.name}"?`) &&
    api(`/nudge-rules/${id}`, { method: 'DELETE' }).then(() => (location.hash = 'nudges/rules'));
  const insert = (p: string) => set({ message: { ...rule.message, body: `${rule.message.body}{{${p}}}` } });
  const offer = rule.offer;
  const setOffer = (o: RuleOffer) => set({ offer: o });
  const parts = offer.offer === 'screen' ? (opts.screens.find((s) => s.screen === offer.screen)?.parts ?? []) : [];

  return (
    <>
      <div className="page-head">
        <div>
          <a href="#nudges/rules">‹ Rules</a>
          <h1>{isNew ? 'New nudge rule' : 'Edit rule'}</h1>
        </div>
      </div>
      <div className="grid2">
        <section className="card rule-form">
          <label>
            Name
            <input
              value={rule.name}
              placeholder="e.g. Eating out is getting pricey"
              onChange={(e) => set({ name: e.target.value })}
            />
          </label>

          <h3>
            <span className="step">1</span> When
          </h3>
          <div className="row">
            <select value={trig} onChange={(e) => pickTrigger(e.target.value)}>
              <optgroup label="When something happens">
                {Object.entries(opts.events).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v as string}
                  </option>
                ))}
              </optgroup>
              <optgroup label="On a schedule">
                <option value="day">Every day</option>
                <option value="week">Every week</option>
                <option value="month">Every month</option>
              </optgroup>
            </select>
            {rule.trigger.every === 'week' && (
              <select
                value={rule.trigger.weekday}
                onChange={(e) => set({ trigger: { ...rule.trigger, weekday: Number(e.target.value) } })}
              >
                {DAYS.map((d, i) => (
                  <option key={d} value={i + 1}>
                    on {d}
                  </option>
                ))}
              </select>
            )}
            {rule.trigger.every === 'month' && (
              <label className="inline">
                on day
                <input
                  type="number"
                  min={1}
                  max={28}
                  value={rule.trigger.dayOfMonth}
                  onChange={(e) => set({ trigger: { ...rule.trigger, dayOfMonth: Number(e.target.value) } })}
                />
              </label>
            )}
          </div>

          {goalRule && (
            <p className="muted small">
              Runs for each savings goal separately. In the conditions, goal numbers such as <i>Savings pace</i> are
              those of that one goal, and the message can name it with {'{{goal}}'}.
            </p>
          )}

          <h3>
            <span className="step">2</span> If
          </h3>
          {checks.length > 1 && (
            <div className="row">
              <div className="seg">
                <button
                  className={rule.condition?.match === 'all' ? 'on' : ''}
                  onClick={() => setChecks(checks, 'all')}
                >
                  All of these are true
                </button>
                <button
                  className={rule.condition?.match === 'any' ? 'on' : ''}
                  onClick={() => setChecks(checks, 'any')}
                >
                  At least one is true
                </button>
              </div>
            </div>
          )}
          {!checks.length && <p className="muted">No condition: the rule fires every time its "when" happens.</p>}
          {checks.map((k, i) => {
            const c = calcOf(k.calculation),
              unit = c?.type === 'money' ? '€' : c?.type === 'percentage' ? '%' : '';
            const peers = calculations.filter((x) => x.type === c?.type && x.id !== k.calculation);
            return (
              <div className="row check" key={i}>
                <select value={k.calculation} onChange={(e) => setCheck(i, fresh(e.target.value, k))}>
                  {calculations.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
                {c?.type === 'boolean' ? (
                  <span className="muted">is true</span>
                ) : (
                  <>
                    <select value={k.op} onChange={(e) => setCheck(i, { op: e.target.value as Check['op'] })}>
                      {Object.entries(opts.operators).map(([o, v]) => (
                        <option key={o} value={o}>
                          {v as string}
                        </option>
                      ))}
                    </select>
                    <select
                      value={k.compareTo ?? ''}
                      onChange={(e) =>
                        setCheck(
                          i,
                          e.target.value
                            ? { compareTo: e.target.value, value: undefined }
                            : { compareTo: undefined, value: 0 },
                        )
                      }
                    >
                      <option value="">a value</option>
                      {peers.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                    {!k.compareTo && (
                      <label className="inline">
                        {unit === '€' && '€'}
                        <input
                          type="number"
                          step="any"
                          value={k.value ?? ''}
                          onChange={(e) => setCheck(i, { value: e.target.value === '' ? '' : Number(e.target.value) })}
                        />
                        {unit === '%' && '%'}
                      </label>
                    )}
                  </>
                )}
                <button
                  className="block-x"
                  title="Remove this condition"
                  onClick={() => setChecks(checks.filter((_, n) => n !== i))}
                >
                  ×
                </button>
              </div>
            );
          })}
          {checks.length < 5 && firstCalc && (
            <button onClick={() => setChecks([...checks, fresh(firstCalc)])}>
              + {checks.length ? 'Another condition' : 'Add a condition'}
            </button>
          )}
          <p className="muted small">
            Conditions use your calculations: they can look back (averages, last week, last year), look ahead (lowest
            balance, spending by month end) and at habits (largest payment, days without spending). Need a new number?{' '}
            <a href="#calculations/new">Build a calculation</a> first, then pick it here.
          </p>

          <h3>
            <span className="step">3</span> Then tell me
          </h3>
          <label>
            Title
            <input
              value={rule.message.title}
              placeholder="Heads up: {{value}} left until payday"
              onChange={(e) => set({ message: { ...rule.message, title: e.target.value } })}
            />
          </label>
          <label>
            Text
            <textarea
              rows={3}
              value={rule.message.body}
              onChange={(e) => set({ message: { ...rule.message, body: e.target.value } })}
            />
          </label>
          <p className="small muted">
            Insert:{' '}
            {Object.entries(opts.placeholders)
              .filter(
                ([, v]) =>
                  (goalRule || !String(v).includes('(goal events)')) &&
                  (trig === 'income_received' || !String(v).includes('(payday)')) &&
                  (trig === 'preference_changed' || !String(v).includes('(preference change)')),
              )
              .map(([k, v]) => (
                <button key={k} className="chip" title={v as string} onClick={() => insert(k)}>{`{{${k}}}`}</button>
              ))}
          </p>

          <h3>
            <span className="step">4</span> How often
          </h3>
          <div className="row">
            <select
              value={rule.firingMode}
              disabled={!rule.condition}
              onChange={(e) => set({ firingMode: e.target.value as Draft['firingMode'] })}
            >
              <option value="edge">Only when it becomes true</option>
              <option value="level">Every time it is checked and true</option>
            </select>
            <label className="inline">
              then stay quiet for
              <input
                type="number"
                min={0}
                max={365}
                value={rule.cooldownDays}
                onChange={(e) => set({ cooldownDays: e.target.value })}
              />
              days
            </label>
          </div>

          <h3>
            <span className="step">5</span> Then offer
          </h3>
          <div className="row">
            <div className="seg">
              <button className={offer.offer === 'event' ? 'on' : ''} onClick={() => setOffer({ offer: 'event' })}>
                What this event offers
              </button>
              <button
                className={offer.offer === 'screen' ? 'on' : ''}
                onClick={() =>
                  offer.offer !== 'screen' &&
                  setOffer({ offer: 'screen', screen: 'home', label: `Open ${opts.screens[0]?.name ?? 'Home'}` })
                }
              >
                Open a screen
              </button>
              <button className={offer.offer === 'none' ? 'on' : ''} onClick={() => setOffer({ offer: 'none' })}>
                No button
              </button>
            </div>
          </div>
          {offer.offer === 'event' && (
            <>
              <label>
                Text of the main button
                <input
                  value={offer.label ?? ''}
                  placeholder="Keep the event's own text"
                  maxLength={40}
                  onChange={(e) =>
                    setOffer(e.target.value ? { offer: 'event', label: e.target.value } : { offer: 'event' })
                  }
                />
              </label>
              <p className="muted small">
                {test && 'outcome' in test && !test.actions?.length
                  ? 'This event has no button of its own. Choose a screen to give its nudges one.'
                  : "The button goes where the user can do something about it; when money has to move, it opens Pay filled in with the nudge's own numbers."}
              </p>
            </>
          )}
          {offer.offer === 'screen' && (
            <>
              <div className="row">
                <select
                  value={offer.screen}
                  onChange={(e) => {
                    const s = opts.screens.find((x) => x.screen === e.target.value)!;
                    const named = opts.screens.some((x) => offer.label === `Open ${x.name}`);
                    setOffer({ offer: 'screen', screen: s.screen, label: named ? `Open ${s.name}` : offer.label });
                  }}
                >
                  {opts.screens.map((s) => (
                    <option key={s.screen} value={s.screen}>
                      {s.name}
                    </option>
                  ))}
                </select>
                {parts.length > 0 && (
                  <select
                    value={offer.item ?? ''}
                    onChange={(e) => {
                      const { item: _, ...rest } = offer;
                      setOffer(e.target.value ? { ...rest, item: e.target.value } : rest);
                    }}
                  >
                    <option value="">at the top</option>
                    {parts.map((p) => (
                      <option key={p.item} value={p.item}>
                        at {p.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <label>
                Text of the button
                <input
                  value={offer.label ?? ''}
                  maxLength={40}
                  onChange={(e) => setOffer({ ...offer, label: e.target.value })}
                />
              </label>
            </>
          )}
          {offer.offer === 'none' && <p className="muted small">The nudge only tells: it gets no button.</p>}

          <div className="row end">
            {message && <span className="error">{message}</span>}
            {!isNew && <button onClick={del}>Delete</button>}
            <button className="primary" disabled={!rule.name.trim() || !rule.message.title.trim()} onClick={save}>
              Save rule
            </button>
          </div>
        </section>

        <section className="card">
          <h2>Try it on today's numbers</h2>
          {!test ? (
            <p className="muted">Checking…</p>
          ) : test.empty ? (
            <p className="muted">
              Write a title and you'll see here whether the rule would send a nudge right now, and what it would say.
            </p>
          ) : test.error && !('outcome' in test) ? (
            <p className="error">{test.error}</p>
          ) : (
            <>
              <p className={`verdict ${test.outcome ? 'yes' : 'no'}`}>
                {test.outcome ? '🔔 Would send a nudge right now' : '😴 Would stay quiet right now'}
              </p>
              {test.error && <p className="error">{test.error}</p>}
              {checks.map((k, i) => (
                <p className="muted" key={i}>
                  {calcOf(k.calculation)?.name} is <b>{test.values?.[i] ?? '—'}</b> today.
                </p>
              ))}
              <div className="nudge preview">
                <Art name={nudgeArt(rule.trigger.type === 'event' ? rule.trigger.event : null)} />
                <div>
                  <b>{test.title || 'Your title'}</b>
                  <p>{test.body}</p>
                  {!!test.actions?.length && <Buttons actions={test.actions} />}
                </div>
              </div>
              {test.actions?.map((a, i) => (
                <p className="muted small" key={i}>
                  <b>{a.label}</b> opens {whereTo(a, opts.screens)}
                  {test.filled &&
                    a.screen === 'pay' &&
                    ", filled in with the nudge's own payment: amount, accounts and description"}
                  .
                </p>
              ))}
              {test.actions && !test.actions.length && <p className="muted small">No button: the nudge only tells.</p>}
              <p className="muted small">Missed-payment placeholders are filled with an example here.</p>
            </>
          )}
        </section>
      </div>
    </>
  );
}

function Rules() {
  const { data, error, reload } = useData<RuleView[]>('/nudge-rules');
  const options = useData<RuleOptions>('/nudge-rules/options');
  const calcs = useData<Catalog>('/calculations/catalog');
  const names: Record<string, string> = Object.fromEntries((calcs.data?.calculations ?? []).map((c) => [c.id, c.name]));
  if (!data || !options.data) return <p className={error ? 'error' : 'muted'}>{error ?? 'Loading…'}</p>;
  const opts = options.data;
  const toggle = (r: RuleView) =>
    api(`/nudge-rules/${r.id}`, { method: 'PATCH', body: { enabled: !r.enabled } }).then(reload);
  return (
    <div className="calc-grid">
      {data.map((r) => (
        <div key={r.id} className={`card rule-card ${r.enabled ? '' : 'off'}`}>
          <div className="row between">
            <span className="chip">{when(r.trigger, opts.events)}</span>
            <button
              className={`switch ${r.enabled ? 'on' : ''}`}
              role="switch"
              aria-checked={r.enabled}
              title={r.enabled ? 'Switch off' : 'Switch on'}
              onClick={() => toggle(r)}
            >
              <i />
            </button>
          </div>
          <a href={`#nudges/rule-${r.id}`}>
            <h2>{r.name}</h2>
          </a>
          <p className="muted small">
            {r.condition
              ? r.condition.checks.map((k, i) => (
                  <span key={i}>
                    {i ? (r.condition?.match === 'any' ? ' or ' : ' and ') : 'If '}
                    <b>{names[k.calculation] ?? 'a calculation'}</b>{' '}
                    {k.op
                      ? `${opts.operators[k.op]} ${k.compareTo ? (names[k.compareTo] ?? 'a calculation') : k.value}`
                      : 'is true'}
                  </span>
                ))
              : 'Always'}{' '}
            → “{r.message.title}”
          </p>
          {r.offer.offer !== 'event' || r.offer.label ? (
            <p className="muted small">
              {r.offer.offer === 'none'
                ? 'No button'
                : r.offer.offer === 'screen'
                  ? `Button “${r.offer.label}” opens ${whereTo(r.offer, opts.screens)}`
                  : `Button “${r.offer.label}”`}
            </p>
          ) : null}
          <p className="muted small">
            {r.fired && r.lastFiredAt
              ? `Sent ${r.fired}× · followed ${r.acted}× · last ${ago(r.lastFiredAt)}`
              : 'Not sent yet'}
          </p>
        </div>
      ))}
      {!data.length && <p className="muted">No rules yet. Make your first one.</p>}
    </div>
  );
}

/** "Did this help?" under a nudge: one tap, and it can be changed. */
function Helpful({ n }: { n: NudgeView }) {
  const [answer, setAnswer] = useState<boolean | null>(n.helpful);
  const say = (helpful: boolean) =>
    api(`/nudges/${n.id}/helpful`, { method: 'POST', body: { helpful } }).then(() => setAnswer(helpful));
  if (answer !== null)
    return (
      <div className="nudge-helpful muted small" data-nudge-helpful>
        Thanks: you said {answer ? 'it helped 👍' : 'it did not help 👎'}.{' '}
        <button className="link" onClick={() => say(!answer)}>
          Change
        </button>
      </div>
    );
  return (
    <div className="nudge-helpful muted small" data-nudge-helpful>
      Did this help?{' '}
      <button className="link" onClick={() => say(true)}>
        👍 Yes
      </button>{' '}
      <button className="link" onClick={() => say(false)}>
        👎 No
      </button>
    </div>
  );
}

export function NudgeList({ items, onDismiss }: { items: NudgeView[]; onDismiss?: (id: string) => void }) {
  return (
    <div className="nudges">
      {items.map((n) => (
        <div key={n.id} className={`nudge ${n.state === 'delivered' ? 'new' : ''}`} data-nudge>
          <Art name={nudgeArt(n.reason?.event)} />
          <div>
            <b>{n.title}</b>
            {n.body && <p>{n.body}</p>}
            {n.actions?.length > 0 && (
              <div className="row nudge-actions">
                {n.actions.map((a, i) => (
                  <a
                    key={i}
                    className={`button small ${i === 0 ? 'primary' : ''}`}
                    href={nudgeHref(a)}
                    onClick={() => noteActed(n.id)}
                    data-nudge-action
                  >
                    {a.label}
                  </a>
                ))}
              </div>
            )}
            <Helpful n={n} />
            <span className="muted small">
              {ago(n.createdAt)} ·{' '}
              {n.channel === 'push' && (
                <>
                  <span className="status">Push message</span> ·{' '}
                </>
              )}
              rule: {n.reason.rule}
            </span>
          </div>
          {onDismiss && (
            <button className="block-x" title="Dismiss" onClick={() => onDismiss(n.id)}>
              ×
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function Inbox() {
  const { data, error, reload } = useData<NudgeInbox>('/nudges');
  // Opening the inbox marks everything as seen (the badge clears), but this view still shows what was new.
  useEffect(() => {
    if (data?.unread)
      api('/nudges/seen', { method: 'POST' }).then(() => window.dispatchEvent(new Event('nudges-seen')));
  }, [data?.unread]);
  if (!data) return <p className={error ? 'error' : 'muted'}>{error ?? 'Loading…'}</p>;
  if (!data.items.length)
    return (
      <section className="card">
        <Empty art="nudges">All quiet ✌️ Nudges show up here when one of your rules has something to say.</Empty>
      </section>
    );
  return (
    <section className="card">
      <NudgeList items={data.items} onDismiss={(id) => api(`/nudges/${id}`, { method: 'DELETE' }).then(reload)} />
    </section>
  );
}

export function Nudges({ sub, admin }: { sub?: string; admin: boolean }) {
  if (admin && sub === 'new')
    return (
      <>
        <AdminNote />
        <RuleForm id="new" />
      </>
    );
  if (admin && sub?.startsWith('rule-'))
    return (
      <>
        <AdminNote />
        <RuleForm key={sub} id={sub.slice(5)} />
      </>
    );
  const rules = admin && sub === 'rules';
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Nudges</h1>
          <p className="muted">Little heads-ups, on your terms. You decide when, why and what they say.</p>
        </div>
        {rules && (
          <a className="button primary" href="#nudges/new">
            + New rule
          </a>
        )}
      </div>
      {admin && (
        <div className="toolbar">
          <div className="seg">
            <a className={rules ? '' : 'on'} href="#nudges">
              Inbox
            </a>
            <a className={`adm ${rules ? 'on' : ''}`} href="#nudges/rules">
              Rules <span className="admin-badge">Admin</span>
            </a>
          </div>
        </div>
      )}
      {rules && <AdminNote />}
      {rules ? <Rules /> : <Inbox />}
    </>
  );
}
