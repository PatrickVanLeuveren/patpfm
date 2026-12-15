import { Fragment, useState } from 'react';
import { api, money } from './api';
import { useData } from './usedata';
import { AdminNote } from './adminmark';

const TABS = [
  ['runs', 'Runs'],
  ['predictions', 'Predictions'],
  ['calculations', 'Calculations'],
  ['nudges', 'Nudges'],
  ['messages', 'Messages'],
] as const;
const CAUSES: Record<string, string> = {
  initial: 'The app started',
  day_passed: 'A new day',
  transaction: 'A transaction came in',
  settings: 'A setting or plan changed',
  recurring_detected: 'A recurring pattern was found',
  forecast_missed: 'An expected payment did not come',
  event: 'An event for the nudge rules',
};
/** The steps of a run, in the order they happen; the colour follows the step, never its size. */
const STEPS = ['Find recurring patterns', 'Predict payments and income', 'Work out free to spend', 'Check nudge rules'];
const COUNTERS: [string, string][] = [
  ['transactionsRead', 'transactions read'],
  ['groupsExamined', 'payers and payees looked at'],
  ['patternsFound', 'patterns found'],
  ['activePatterns', 'active patterns'],
  ['predictionsWritten', 'predictions in the outlook'],
  ['predictionsChanged', 'predictions added or removed'],
];

const at = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
const ms = (v: number | null) => (v === null ? '…' : v < 1000 ? `${Math.round(v)} ms` : `${(v / 1000).toFixed(2)} s`);
const cause = (c: string, d: any) =>
  c === 'event' && d?.event ? `Event: ${String(d.event).replace(/_/g, ' ')}` : (CAUSES[c] ?? c.replace(/_/g, ' '));
const shown = (v: any) =>
  v === null || v === undefined
    ? '—'
    : typeof v === 'number'
      ? money(v)
      : typeof v === 'object' && typeof v.amount === 'number'
        ? money(v.amount)
        : typeof v === 'object' && 'value' in v
          ? String(v.value)
          : JSON.stringify(v);

/** One run as a strip: each step a segment as wide as the time it took. */
function StepBar({ steps, scale }: { steps: { name: string; ms: number }[]; scale: number }) {
  return (
    <div className="stepbar" role="img" aria-label={steps.map((s) => `${s.name} ${ms(s.ms)}`).join(', ')}>
      {steps.map((s, i) => (
        <i
          key={i}
          className={`s${STEPS.indexOf(s.name) + 1}`}
          style={{ width: `${Math.max(1.5, (s.ms / scale) * 100)}%` }}
          title={`${s.name}: ${ms(s.ms)}`}
        />
      ))}
    </div>
  );
}
const Legend = () => (
  <div className="legend">
    {STEPS.map((s, i) => (
      <span key={s}>
        <i className={`s${i + 1}`} />
        {s}
      </span>
    ))}
  </div>
);

function Runs({ d }: { d: any }) {
  const [open, setOpen] = useState<number | null>(null);
  const scale = Math.max(1, ...d.runs.map((r: any) => r.ms));
  if (!d.runs.length)
    return (
      <section className="card">
        <p className="muted">Nothing has been worked out yet.</p>
      </section>
    );
  return (
    <section className="card">
      <h2>What was worked out, and why</h2>
      <p className="muted small">
        Every time something changes for a user, the app goes through the same steps: find recurring patterns, predict
        what comes next, work out free to spend, check the nudge rules. One line is one such run. Open a line for the
        detail.
      </p>
      <Legend />
      <table className="tx report labelled">
        <thead>
          <tr>
            <th>When</th>
            <th>Triggered by</th>
            <th className="num">Took</th>
            <th className="bar-col">Steps</th>
            <th>Free to spend</th>
            <th>Rules</th>
          </tr>
        </thead>
        <tbody>
          {d.runs.map((r: any) => {
            const sent = r.rules.filter((x: any) => x.sent).length;
            return (
              <Fragment key={r.id}>
                <tr className="pick" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
                  <td>
                    <b>{at(r.startedAt)}</b>
                    <div className="muted small">
                      {r.user}
                      {r.round ? ` · round ${r.round}` : ''}
                    </div>
                  </td>
                  <td data-label="Triggered by">{cause(r.cause, r.detail)}</td>
                  <td data-label="Took" className="num">
                    {ms(r.ms)}
                  </td>
                  <td className="bar-col">
                    <StepBar steps={r.steps} scale={scale} />
                  </td>
                  <td data-label="Free to spend">
                    {r.after === null ? (
                      <span className="muted">—</span>
                    ) : r.before === null || r.before === r.after ? (
                      <span className="muted">{r.before === null ? money(r.after) : 'unchanged'}</span>
                    ) : (
                      <>
                        {money(r.before)} → <b>{money(r.after)}</b>
                      </>
                    )}
                  </td>
                  <td data-label="Rules">
                    {r.rules.length ? (
                      <span>
                        {r.rules.length} checked
                        {sent ? (
                          <>
                            {' '}
                            · <b>{sent} sent</b>
                          </>
                        ) : (
                          ''
                        )}
                      </span>
                    ) : (
                      <span className="muted">none due</span>
                    )}
                  </td>
                </tr>
                {open === r.id && (
                  <tr className="detail">
                    <td colSpan={6}>
                      <div className="grid2">
                        <div>
                          <h3>Steps</h3>
                          <table className="plain">
                            <tbody>
                              {r.steps.map((s: any, i: number) => (
                                <tr key={i}>
                                  <td>
                                    <i className={`dot s${STEPS.indexOf(s.name) + 1}`} />
                                    {s.name}
                                  </td>
                                  <td className="num">{ms(s.ms)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          <h3>Numbers</h3>
                          <table className="plain">
                            <tbody>
                              {COUNTERS.filter(([k]) => r.stats[k] !== undefined).map(([k, label]) => (
                                <tr key={k}>
                                  <td>{label}</td>
                                  <td className="num">{r.stats[k]}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <div>
                          <h3>Nudge rules checked</h3>
                          {!r.rules.length ? (
                            <p className="muted small">No rule was due in this run.</p>
                          ) : (
                            <table className="plain">
                              <tbody>
                                {r.rules.map((x: any, i: number) => (
                                  <tr key={i}>
                                    <td>
                                      <b>{x.rule}</b>
                                      {x.subject && <span className="muted"> · {x.subject}</span>}
                                      <div className="muted small">on: {String(x.event).replace(/_/g, ' ')}</div>
                                    </td>
                                    <td className="num">
                                      <span className={`status ${x.sent ? 'good' : ''}`}>
                                        {x.sent ? 'nudge sent' : x.why}
                                      </span>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function Predictions({ d }: { d: any }) {
  const runs = d.runs.filter((r: any) => r.steps.some((s: any) => s.name === STEPS[1]));
  const of = (r: any, name: string) => r.steps.find((s: any) => s.name === name)?.ms ?? 0;
  const avg = (f: (r: any) => number) =>
    runs.length ? runs.reduce((a: number, r: any) => a + f(r), 0) / runs.length : null;
  return (
    <>
      <section className="card">
        <h2>How the predictions are made</h2>
        <p>
          Predictions are made again, for one user at a time, whenever that user's data changes. A change the user makes
          (a plan, a setting) is worked out in the request. Transactions from a feed are stored at once and their user
          waits in a queue for a moment, so a burst is worked out once. After the day changes every user gets a moment
          of their own in that queue; someone who opens the app before their turn is done first.
        </p>
        <table className="plain kv">
          <tbody>
            <tr>
              <td>Users brought up to date at the same time</td>
              <td className="num">
                <b>up to {d.method.refreshConcurrency}</b>
              </td>
            </tr>
            <tr>
              <td>After a change the user makes</td>
              <td className="num">
                <b>that one user, within the request</b>
              </td>
            </tr>
            <tr>
              <td>After transactions from a feed</td>
              <td className="num">
                <b>
                  {d.method.recomputeDelayMs
                    ? `from the queue, ${d.method.recomputeDelayMs / 1000} s after the first of a burst`
                    : 'within the request'}
                </b>
              </td>
            </tr>
            <tr>
              <td>After the day changes</td>
              <td className="num">
                <b>everyone, spread over {d.method.dayRollSpreadMinutes} minutes</b>
              </td>
            </tr>
            <tr>
              <td>Waiting in the queue now</td>
              <td className="num">
                <b>
                  {d.queue.waiting} {d.queue.waiting === 1 ? 'user' : 'users'}
                  {d.queue.overdueSeconds > 0 && `, the longest ${d.queue.overdueSeconds} s past their moment`}
                  {d.queue.failed > 0 && `; ${d.queue.failed} given up after five attempts`}
                </b>
              </td>
            </tr>
            <tr>
              <td>Data read to find patterns</td>
              <td className="num">
                <b>{d.method.window}</b>
              </td>
            </tr>
            <tr>
              <td>Prepared data or a sliding window</td>
              <td className="num">
                <b>{d.method.preparedData ? 'yes' : 'not used'}</b>
              </td>
            </tr>
            <tr>
              <td>Average time to find patterns (last {runs.length} runs)</td>
              <td className="num">
                <b>{ms(avg((r) => of(r, STEPS[0])))}</b>
              </td>
            </tr>
            <tr>
              <td>Average time to write the predictions</td>
              <td className="num">
                <b>{ms(avg((r) => of(r, STEPS[1])))}</b>
              </td>
            </tr>
            <tr>
              <td>Average transactions read per run</td>
              <td className="num">
                <b>{runs.length ? Math.round(avg((r) => r.stats.transactionsRead ?? 0)!) : '—'}</b>
              </td>
            </tr>
          </tbody>
        </table>
        <p className="muted small">
          A run groups transactions by payer or payee and looks for a rhythm in each group, then writes the predictions
          that changed. After a feed it reads only the groups that got transactions; once a day, and after a change the
          user makes, it reads the user's whole booked history. The times above show what that costs today.
        </p>
      </section>
      <section className="card">
        <h2>Rounds over all users</h2>
        <p className="muted small">
          A round brings every active user up to date. "Work" is the time of all runs added up; with several users at
          the same time the round itself takes less.
        </p>
        {!d.rounds.length ? (
          <p className="muted">No round yet.</p>
        ) : (
          <table className="tx report labelled">
            <thead>
              <tr>
                <th>Started</th>
                <th>Why</th>
                <th className="num">Users</th>
                <th className="num">At the same time</th>
                <th className="num">Round took</th>
                <th className="num">Work</th>
                <th className="num">Failed</th>
              </tr>
            </thead>
            <tbody>
              {d.rounds.map((b: any) => (
                <tr key={b.id}>
                  <td>
                    <b>{at(b.startedAt)}</b>
                    <div className="muted small">round {b.id}</div>
                  </td>
                  <td data-label="Why">{CAUSES[b.cause] ?? b.cause}</td>
                  <td data-label="Users" className="num">
                    {b.users}
                  </td>
                  <td data-label="At the same time" className="num">
                    {b.concurrency}
                  </td>
                  <td data-label="Round took" className="num">
                    {ms(b.ms)}
                  </td>
                  <td data-label="Work" className="num">
                    {ms(b.workMs)}
                  </td>
                  <td data-label="Failed" className="num">
                    {b.failed ? <span className="status warn">{b.failed}</span> : 0}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}

function Calculations({ d }: { d: any }) {
  return (
    <>
      <section className="card">
        <h2>Results that changed</h2>
        <p className="muted small">
          Each time a stored result changes, the old value, the new one and the reason are kept.
        </p>
        {!d.changes.length ? (
          <p className="muted">No changes yet.</p>
        ) : (
          <table className="tx report labelled">
            <thead>
              <tr>
                <th>When</th>
                <th>Calculation</th>
                <th>Change</th>
                <th>Because</th>
              </tr>
            </thead>
            <tbody>
              {d.changes.map((h: any) => (
                <tr key={h.id}>
                  <td>
                    <b>{at(h.at)}</b>
                    <div className="muted small">{h.user}</div>
                  </td>
                  <td data-label="Calculation">{h.name}</td>
                  <td data-label="Change">
                    {h.previous === null ? '' : `${shown(h.previous)} → `}
                    <b>{shown(h.value)}</b>
                  </td>
                  <td data-label="Because">{cause(h.cause, h.detail)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="card">
        <h2>Latest stored results</h2>
        <table className="tx report labelled">
          <thead>
            <tr>
              <th>Calculation</th>
              <th>Value</th>
              <th>Worked out</th>
            </tr>
          </thead>
          <tbody>
            {d.results.map((r: any, i: number) => (
              <tr key={i}>
                <td>
                  <b>{r.name}</b>
                  <div className="muted small">{r.user}</div>
                </td>
                <td data-label="Value">{shown(r.value)}</td>
                <td data-label="Worked out">
                  {at(r.at)}
                  {r.stale && <span className="status warn">out of date</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small">
          Calculations you build yourself are worked out when a screen or a rule asks for them; only the ones the app
          keeps a history of are stored here.
        </p>
      </section>
    </>
  );
}

function Nudges({ d }: { d: any }) {
  return (
    <section className="card">
      <h2>Nudges sent</h2>
      <p className="muted small">
        What went to the inbox, by which rule, and the value the rule saw. Which rules were checked without sending is
        under Runs.
      </p>
      {!d.nudges.length ? (
        <p className="muted">No nudges yet.</p>
      ) : (
        <table className="tx report labelled">
          <thead>
            <tr>
              <th>When</th>
              <th>Message</th>
              <th>Rule</th>
              <th>State</th>
            </tr>
          </thead>
          <tbody>
            {d.nudges.map((n: any) => (
              <tr key={n.id}>
                <td>
                  <b>{at(n.at)}</b>
                  <div className="muted small">{n.user}</div>
                </td>
                <td data-label="Message">
                  <b>{n.title}</b>
                  {n.body && <div className="muted small">{n.body}</div>}
                </td>
                <td data-label="Rule">
                  {n.reason?.rule ?? '—'}
                  <div className="muted small">on: {String(n.reason?.event ?? '').replace(/_/g, ' ')}</div>
                </td>
                <td data-label="State">
                  <span className="status">{n.state}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Messages({ d, reload }: { d: any; reload: () => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const relay = () =>
    api('/outbox/relay', { method: 'POST', body: {} })
      .then((r) => {
        setNote(
          r.published ? `${r.published} message${r.published > 1 ? 's' : ''} handed over` : 'Nothing was waiting',
        );
        reload();
      })
      .catch((e) => setNote(e.message));
  return (
    <section className="card">
      <div className="row between">
        <h2>Messages the app publishes</h2>
        {d.method.canRelay && (
          <button onClick={relay} disabled={!d.totals.waiting}>
            Hand over waiting{d.totals.waiting ? ` (${d.totals.waiting})` : ''}
          </button>
        )}
      </div>
      <p className="muted small">
        There is no Kafka here. Each message is written to the outbox table in the same step as the change it describes,
        with the topic and key it would have on Kafka. "Hand over" does what the relay would: it takes the waiting
        messages in order and marks them published.
      </p>
      {note && (
        <p className="muted small" role="status">
          {note}
        </p>
      )}
      {!d.messages.length ? (
        <p className="muted">No messages yet.</p>
      ) : (
        <table className="tx report labelled">
          <thead>
            <tr>
              <th>Written</th>
              <th>Message</th>
              <th>Topic and key</th>
              <th>State</th>
            </tr>
          </thead>
          <tbody>
            {d.messages.map((m: any) => (
              <Fragment key={m.id}>
                <tr className="pick" onClick={() => setOpen(open === m.id ? null : m.id)} aria-expanded={open === m.id}>
                  <td>
                    <b>{at(m.at)}</b>
                    <div className="muted small">#{m.id}</div>
                  </td>
                  <td data-label="Message">
                    <code>{m.type}</code>
                    {m.historical && <span className="status">historical</span>}
                  </td>
                  <td data-label="Topic">
                    <span>
                      <code>{m.topic}</code>
                      <div className="muted small">key: {m.user ?? m.key}</div>
                    </span>
                  </td>
                  <td data-label="State">
                    {m.publishedAt ? (
                      <span className="status good">handed over</span>
                    ) : (
                      <span className="status warn">waiting</span>
                    )}
                  </td>
                </tr>
                {open === m.id && (
                  <tr className="detail">
                    <td colSpan={4}>
                      <pre>{JSON.stringify(m.payload, null, 2)}</pre>
                      {m.publishedAt && (
                        <p className="muted small">
                          Handed over {at(m.publishedAt)} · Kafka key {m.key}
                        </p>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function Reporting({ sub }: { sub?: string }) {
  const { data, error, reload } = useData<any>('/reporting');
  const tab = TABS.some(([id]) => id === sub) ? sub! : 'runs';
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Reporting</h1>
          <p className="muted">What the app worked out, what set it off, and what it told the outside world.</p>
        </div>
        <button onClick={reload}>Refresh</button>
      </div>
      <AdminNote />
      {!data ? (
        <p className={error ? 'error' : 'muted'}>{error ?? 'Loading…'}</p>
      ) : (
        <>
          <div className="tiles">
            <div className="card tile">
              <span className="muted small">Runs in the last 24 hours</span>
              <b>{data.totals.runs}</b>
            </div>
            <div className="card tile">
              <span className="muted small">Nudges in the last 24 hours</span>
              <b>{data.totals.nudges}</b>
            </div>
            <div className="card tile">
              <span className="muted small">Messages waiting</span>
              <b>{data.totals.waiting}</b>
            </div>
            <div className="card tile">
              <span className="muted small">Showing</span>
              <b>{data.scope}</b>
            </div>
          </div>
          <div className="toolbar">
            <div className="seg">
              {TABS.map(([id, name]) => (
                <a key={id} className={tab === id ? 'on' : ''} href={`#reporting/${id}`}>
                  {name}
                </a>
              ))}
            </div>
          </div>
          {tab === 'runs' ? (
            <Runs d={data} />
          ) : tab === 'predictions' ? (
            <Predictions d={data} />
          ) : tab === 'calculations' ? (
            <Calculations d={data} />
          ) : tab === 'nudges' ? (
            <Nudges d={data} />
          ) : (
            <Messages d={data} reload={reload} />
          )}
        </>
      )}
    </>
  );
}
