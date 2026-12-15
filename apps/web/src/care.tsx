import { Fragment, useState } from 'react';
import { api, day } from './api';
import { useData } from './usedata';
import type { CareBucket, CareOverview } from '@patpfm/api-contract';
import { AdminNote } from './adminmark';

/**
 * The admin page that says what the app is for: the questions a user has about money, how the app
 * answers each, how it takes stress away, and a score for how well that works out per user and
 * per kind of user. It is for the people who improve the app; a customer does not see it.
 */

const TABS = [
  ['questions', 'Questions and answers'],
  ['stress', 'Financial stress'],
  ['groups', 'Who we do well for'],
  ['users', 'Score per user'],
] as const;

/** A score from 0 to 100 as a bar with the number written out; the label says it in words, so colour carries nothing alone. */
function Score({ value, wide }: { value: number | null; wide?: boolean }) {
  if (value === null) return <span className="muted small">not applicable</span>;
  return (
    <span className={`score${wide ? ' wide' : ''}`} role="img" aria-label={`${value} out of 100`}>
      <span className="score-track">
        <i style={{ width: `${value}%` }} />
      </span>
      <b>{value}</b>
    </span>
  );
}
const band = (v: number) => (v >= 75 ? 'Well arranged' : v >= 50 ? 'Partly arranged' : 'Needs attention');

function Questions({ d }: { d: CareOverview }) {
  return (
    <>
      <p className="muted">
        The {d.questions.length} questions a user brings to a money app. For each: how the app answers it, where, what
        that does for peace of mind, and how well it works out over all users today. The score has two sides.{' '}
        <b>The app’s answer</b>: the app has an answer and it reaches the user. <b>How users fare</b>: the user is
        better off. A question that does not apply to a user (no loan, nothing shared) is left out of that user’s score.
      </p>
      {d.questions.map((q, i) => (
        <section className="card care-q" key={q.key} data-care-question={q.key}>
          <div className="row between">
            <h2>
              <span className="care-n">{i + 1}</span>
              {q.question}
            </h2>
            <div className="care-qscore">
              <Score value={q.score} wide />
              <span className="muted small">
                {q.score === null ? '' : band(q.score)} · weight {q.weight}%
                {q.low ? ` · ${q.low} of ${q.users} users under 50` : ''}
              </span>
            </div>
          </div>
          <p className="care-sides muted small" data-care-sides>
            The app’s answer <Score value={q.scoreAnswer} /> How users fare <Score value={q.scoreOutcome} />
            {q.users < d.users.length ? ` · counts for ${q.users} of ${d.users.length} users` : ''}
          </p>
          <dl className="care-dl">
            <dt>How it is answered</dt>
            <dd>{q.answer}</dd>
            <dt>Where</dt>
            <dd>{q.where.join(' · ')}</dd>
            <dt>Peace of mind</dt>
            <dd>{q.stress}</dd>
          </dl>
        </section>
      ))}
    </>
  );
}

function Stress({ d }: { d: CareOverview }) {
  const calm = d.questions.find((q) => q.key === 'calm'),
    short = d.questions.find((q) => q.key === 'short');
  return (
    <>
      <section className="card">
        <h2>Taking financial stress away</h2>
        <p>
          Money stress comes from three things: not knowing where you stand, being surprised, and feeling judged or
          powerless. The app is built against each of them. This is how.
        </p>
        <div className="care-calm">
          {d.calm.map((c) => (
            <div key={c.title} className="care-calm-item">
              <b>{c.title}</b>
              <p>{c.how}</p>
              <span className="muted small">{c.where}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="card">
        <h2>How it is measured</h2>
        <p className="muted">
          Two of the scores are about stress directly. They are read from what happened, not from what users say.
        </p>
        <table className="plain">
          <tbody>
            <tr>
              <td>
                <b>Will I make it to payday?</b>
                <br />
                <span className="muted small">
                  Lowest predicted balance against the buffer, days below zero in the last 90 days, whether a buffer is
                  set
                </span>
              </td>
              <td className="num">
                <Score value={short?.score ?? null} />
              </td>
            </tr>
            <tr>
              <td>
                <b>Can I stop thinking about it?</b>
                <br />
                <span className="muted small">
                  Number of nudges per week (more than three a week costs points), nothing left open that needs the user
                </span>
              </td>
              <td className="num">
                <Score value={calm?.score ?? null} />
              </td>
            </tr>
          </tbody>
        </table>
        <p className="muted small">
          Not measured: how a user feels. That needs asking them; the score only shows whether the conditions for calm
          are there.
        </p>
      </section>
    </>
  );
}

function BucketList({
  title,
  intro,
  rows,
  empty,
  sign,
}: {
  title: string;
  intro: string;
  rows: CareBucket[];
  empty: string;
  sign: string;
}) {
  return (
    <section className="card" data-care-buckets={sign}>
      <h2>{title}</h2>
      <p className="muted">{intro}</p>
      {!rows.length ? (
        <p className="muted">{empty}</p>
      ) : (
        <div className="scroll-x">
          <table className="plain care-buckets">
            <thead>
              <tr>
                <th>Characteristic</th>
                <th>Share of users</th>
                <th className="num">Score</th>
                <th className="num">Against all</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.trait + b.value}>
                  <td>
                    <b>{b.value}</b>
                    <br />
                    <span className="muted small">
                      {b.traitName}
                      {sign === 'down' && b.weakest
                        ? ` · loses most on “${b.weakest}”`
                        : sign === 'up' && b.strongest
                          ? ` · strongest on “${b.strongest}”`
                          : ''}
                    </span>
                  </td>
                  <td>
                    <span className="share">
                      <span className="score-track">
                        <i style={{ width: `${b.share}%` }} />
                      </span>
                      {b.share}% <span className="muted small">({b.users})</span>
                    </span>
                  </td>
                  <td className="num">
                    <b>{b.score}</b>
                  </td>
                  <td className="num">
                    {b.difference > 0 ? '▲ +' : '▼ −'}
                    {Math.abs(b.difference)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Groups({ d }: { d: CareOverview }) {
  const [all, setAll] = useState(false);
  const small = d.users.length < 20;
  return (
    <>
      <p className="muted">
        Users are grouped by characteristics read from their data (kind of income, housing, fixed costs and so on),
        never by name. A group is listed when its average score is three points or more away from the average of all
        users ({d.average}).
      </p>
      {small && (
        <p className="care-warn">
          There are {d.users.length} users. With so few, one person moves a group: read these as a direction, not as a
          finding.
        </p>
      )}
      <div className="grid2">
        <BucketList
          sign="up"
          title="Where we do particularly well"
          intro="Groups that score above the average."
          rows={d.well}
          empty="No group stands out above the average."
        />
        <BucketList
          sign="down"
          title="Where we need to improve"
          intro="Groups that score below the average, with the question that costs them most."
          rows={d.improve}
          empty="No group falls behind the average."
        />
      </div>
      <section className="card">
        <div className="row between">
          <h2>All groups</h2>
          <button className="link" onClick={() => setAll(!all)}>
            {all ? 'Hide' : 'Show all characteristics'}
          </button>
        </div>
        {all && (
          <div className="scroll-x">
            <table className="plain care-buckets wide">
              <thead>
                <tr>
                  <th>Characteristic</th>
                  <th>Group</th>
                  <th>Share of users</th>
                  <th className="num">Score</th>
                  <th className="num">Against all</th>
                  <th>Behind all users most on</th>
                </tr>
              </thead>
              <tbody>
                {d.buckets.map((b) => (
                  <tr key={b.trait + b.value}>
                    <td className="muted">{b.traitName}</td>
                    <td>
                      <b>{b.value}</b>
                    </td>
                    <td>
                      <span className="share">
                        <span className="score-track">
                          <i style={{ width: `${b.share}%` }} />
                        </span>
                        {b.share}% <span className="muted small">({b.users})</span>
                      </span>
                    </td>
                    <td className="num">{b.score}</td>
                    <td className="num">
                      {b.difference === 0 ? '—' : `${b.difference > 0 ? '+' : '−'}${Math.abs(b.difference)}`}
                    </td>
                    <td className="muted small">{b.weakest ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function Users({ d }: { d: CareOverview }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="card">
      <h2>Score per user</h2>
      <p className="muted">
        How well each question is arranged for each user, from 0 to 100. Open a user to see what the score is made of,
        and which side each indicator belongs to. No amounts of a user are shown beyond what the indicators need.
      </p>
      <div className="scroll-x">
        <table className="plain care-users">
          <thead>
            <tr>
              <th>User</th>
              <th className="num">Score</th>
              {d.questions.map((q, i) => (
                <th key={q.key} className="num" title={q.question}>
                  {i + 1}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {d.users.map((u) => (
              <Fragment key={u.id}>
                <tr className="pickable" onClick={() => setOpen(open === u.id ? null : u.id)} data-care-user>
                  <td>
                    <button className="link" aria-expanded={open === u.id}>
                      {open === u.id ? '▾' : '▸'} {u.name}
                    </button>
                    <br />
                    <span className="muted small">{u.label}</span>
                  </td>
                  <td className="num">
                    <b>{u.total}</b>
                  </td>
                  {u.parts.map((p) => (
                    <td key={p.key} className="num">
                      {p.score ?? '—'}
                    </td>
                  ))}
                </tr>
                {open === u.id && (
                  <tr>
                    <td colSpan={2 + u.parts.length} className="care-detail">
                      <p className="muted small">
                        {Object.entries(u.traits)
                          .map(([k, v]) => `${d.traits[k]}: ${v}`)
                          .join(' · ')}
                      </p>
                      <table className="plain">
                        <tbody>
                          {u.parts.map((p, i) => (
                            <Fragment key={p.key}>
                              <tr>
                                <td colSpan={2}>
                                  <b>
                                    {i + 1}. {d.questions[i].question}
                                  </b>
                                </td>
                                <td className="num">
                                  <Score value={p.score} />
                                </td>
                              </tr>
                              {p.indicators.map((x) => (
                                <tr key={x.label}>
                                  <td className="muted">
                                    {x.label}
                                    <span className="tag">
                                      {x.side === 'answer' ? 'the app’s answer' : 'how the user fares'}
                                    </span>
                                  </td>
                                  <td>{x.value}</td>
                                  <td className="num muted">{x.points === null ? 'not counted' : x.points}</td>
                                </tr>
                              ))}
                            </Fragment>
                          ))}
                        </tbody>
                      </table>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Columns: {d.questions.map((q, i) => `${i + 1} ${q.question}`).join(' · ')}</p>
    </section>
  );
}

export function Care({ sub }: { sub?: string }) {
  const { data, error, reload } = useData<CareOverview>('/care');
  const [busy, setBusy] = useState(false);
  const tab = TABS.some(([id]) => id === sub) ? sub! : 'questions';
  const again = () => {
    setBusy(true);
    api('/care/refresh', { method: 'POST' })
      .then(reload)
      .finally(() => setBusy(false));
  };
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Care</h1>
          <p className="muted">
            What users want to know about their money, how the app answers it, and how well that works out for them.
          </p>
        </div>
        <button onClick={again} disabled={busy}>
          {busy ? 'Working it out…' : 'Work out again'}
        </button>
      </div>
      <AdminNote />
      {!data ? (
        <p className={error ? 'error' : 'muted'}>{error ?? 'Loading…'}</p>
      ) : (
        <>
          <div className="tiles">
            <div className="card tile">
              <span className="muted small">Average score, {day(data.today)}</span>
              <b>
                {data.average}
                <small> / 100</small>
              </b>
              <span className="muted small">
                {data.label} · the app’s answer {data.answer ?? '—'} · how users fare {data.outcome ?? '—'}
              </span>
            </div>
            {data.bands.map((b) => (
              <div className="card tile" key={b.label}>
                <span className="muted small">{b.label}</span>
                <b>{b.share}%</b>
                <span className="muted small">
                  {b.users} of {data.users.length} users
                </span>
              </div>
            ))}
          </div>
          {data.history.length > 1 && (
            <p className="muted small">
              Average over time:{' '}
              {data.history
                .slice(-8)
                .map((h) => `${day(h.day)} ${h.score}`)
                .join(' · ')}
            </p>
          )}
          <div className="toolbar">
            <div className="seg">
              {TABS.map(([id, name]) => (
                <a key={id} className={tab === id ? 'on' : ''} href={`#care/${id}`}>
                  {name}
                </a>
              ))}
            </div>
          </div>
          {tab === 'questions' ? (
            <Questions d={data} />
          ) : tab === 'stress' ? (
            <Stress d={data} />
          ) : tab === 'groups' ? (
            <Groups d={data} />
          ) : (
            <Users d={data} />
          )}
        </>
      )}
    </>
  );
}
