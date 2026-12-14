import type { ReactNode } from 'react';
import { AccountLine } from './accounts';
import { day, dayLong, money, money0, monthYear } from './api';
import { useData } from './usedata';
import { Amount, Loading } from './pages';

interface Step {
  key: string;
  label: string;
  delta: number;
  how: ReactNode;
  detail: ReactNode;
}

/** Free to spend opened up: from the balance down to the amount, each step with the data behind it. */
export function FreeToSpendExplain() {
  const { data: x, error } = useData<any>('/free-to-spend/explain');
  if (!x) return <Loading error={error} />;
  const b = x.breakdown;
  const items = (rows: any[], empty: string) =>
    !rows.length ? (
      <p className="muted">{empty}</p>
    ) : (
      <table>
        <tbody>
          {rows.map((i, n) => (
            <tr
              key={n}
              className={i.seriesId ? 'click' : ''}
              onClick={() => {
                if (i.seriesId) location.hash = `#recurring/${i.seriesId}`;
              }}
            >
              <td className="ava-cell">
                <span className="ava">{i.icon}</span>
              </td>
              <td>
                {i.seriesId ? (
                  <a className="plain" href={`#recurring/${i.seriesId}`}>
                    <b>{i.name}</b>
                  </a>
                ) : (
                  <b>{i.name}</b>
                )}
                <div className="muted small">
                  {dayLong(i.date)}
                  {i.nominal ? ` · moved from ${day(i.nominal)}` : ''}
                  {i.seriesId
                    ? i.seenTwice
                      ? ' · predicted from two payments so far'
                      : ' · predicted from its pattern'
                    : i.source === 'one_off'
                      ? ' · planned by you'
                      : ' · announced by the bank'}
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
  const used = x.dayToDay.months.filter((m: any) => m.used);
  const sorted = [...used].sort((p: any, q: any) => p.perDay - q.perDay);
  const middle =
    sorted.length % 2 ? [sorted[sorted.length >> 1]] : sorted.slice((sorted.length >> 1) - 1, (sorted.length >> 1) + 1);
  const steps: Step[] = [
    {
      key: 'balance',
      label: 'In your account',
      delta: b.balance,
      how: 'The balances of the accounts that count for free to spend, added up.',
      detail: (
        <>
          {x.accounts
            .filter((a: any) => a.counted)
            .map((a: any) => (
              <AccountLine key={a.id} a={a} />
            ))}
          {x.accounts.some((a: any) => !a.counted) && (
            <p className="muted small">
              Not counted:{' '}
              {x.accounts
                .filter((a: any) => !a.counted)
                .map((a: any) => `${a.name} (${money0(a.balance)})`)
                .join(', ')}
              . Savings and other accounts stay out unless you include them under Admin.
            </p>
          )}
        </>
      ),
    },
    {
      key: 'income',
      label: 'Still coming in',
      delta: b.expectedIncome,
      how: `Income that is expected before ${day(x.period.end)}.`,
      detail: items(x.income, 'No income is expected before the period ends.'),
    },
    {
      key: 'payments',
      label: 'Bills on the way',
      delta: -b.expectedPayments,
      how: `Recurring and announced payments up to and including ${day(x.period.lastDay)}.`,
      detail: items(x.payments, 'No payments are expected in this period.'),
    },
    {
      key: 'daytoday',
      label: 'Everyday spending',
      delta: -b.dayToDay,
      how: (
        <>
          {money(x.dayToDay.perDay)} a day × {x.dayToDay.days} days. The amount per day is the middle one of your last
          six months, without transfers and fixed costs: recurring payments, and payments for housing, phone, insurance,
          childcare, loans, taxes and subscriptions.
        </>
      ),
      detail: (
        <table>
          <thead>
            <tr>
              <th>Month</th>
              <th className="right">Everyday spending</th>
              <th className="right">Per day</th>
            </tr>
          </thead>
          <tbody>
            {x.dayToDay.months.map((m: any) => (
              <tr key={m.month} className={middle.includes(m) ? 'picked' : ''}>
                <td>
                  {monthYear(m.month)}
                  {middle.includes(m) && (
                    <span className="tag">{middle.length > 1 ? 'one of the two in the middle' : 'the middle one'}</span>
                  )}
                  {!m.used && (
                    <span className="muted small">
                      {m.partial ? ' · only part of this month is in your bank data' : ' · no data'}
                    </span>
                  )}
                </td>
                <td className="right num">{money0(m.total)}</td>
                <td className="right num">{m.used ? money(m.perDay) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ),
    },
    {
      key: 'goals',
      label: 'Set aside for goals',
      delta: -b.goals,
      how:
        x.goals.payday && x.goals.payday.status !== 'open' && x.goals.items.length
          ? `You already ${x.goals.payday.status === 'done' ? 'moved' : 'skipped'} the amounts for the payday of ${day(x.goals.payday.date)}, so nothing is kept apart now.`
          : 'The monthly amounts of your goals, kept apart until you have moved them after payday.',
      detail: !x.goals.items.length ? (
        <p className="muted">
          No goal has a monthly amount. <a href="#goals">Goals ›</a>
        </p>
      ) : (
        <table>
          <tbody>
            {x.goals.items.map((g: any) => (
              <tr key={g.id}>
                <td>🎯 {g.name}</td>
                <td className="right num">{money(g.monthly)} a month</td>
              </tr>
            ))}
          </tbody>
        </table>
      ),
    },
    {
      key: 'bills',
      label: 'Set aside for yearly bills',
      delta: -b.bills,
      how: x.bills.smoothing
        ? 'For each quarterly to yearly bill: the part of its cycle that has passed. A bill that is due in this period is already under "Bills on the way".'
        : 'Bill smoothing is off, so nothing is put by. You can switch it on under Preferences.',
      detail: !x.bills.items.length ? (
        <p className="muted">
          {x.bills.smoothing ? 'No quarterly to yearly bills found.' : <a href="#preferences">Preferences ›</a>}
        </p>
      ) : (
        <table>
          <tbody>
            {x.bills.items.map((i: any) => (
              <tr
                key={i.id}
                className="click"
                onClick={() => {
                  location.hash = `#recurring/${i.id}`;
                }}
              >
                <td>
                  <a className="plain" href={`#recurring/${i.id}`}>
                    <b>{i.name}</b>
                  </a>
                  <div className="muted small">
                    {money0(i.amount)} · next {i.next ? day(i.next) : 'unknown'}
                    {i.dueThisPeriod ? ' · due this period' : ''}
                  </div>
                </td>
                <td className="right num">{money(i.reserve)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ),
    },
    {
      key: 'buffer',
      label: 'Safety buffer',
      delta: -b.buffer,
      how: 'The amount you always want to keep. You set it yourself.',
      detail: (
        <p>
          <a href="#preferences">Change it under Preferences ›</a>
        </p>
      ),
    },
  ];
  const top = Math.max(b.balance + b.expectedIncome, 1),
    floor = Math.min(0, x.amount);
  const pos = (v: number) => ((v - floor) / (top - floor)) * 100;
  let running = 0;
  const rows = steps.map((s) => {
    const before = running;
    running += s.delta;
    return { ...s, before, after: running };
  });
  return (
    <>
      <p className="crumbs">
        <a className="link" href="#home">
          ‹ Home
        </a>
      </p>
      <div className="page-head">
        <div>
          <h1>How free to spend is calculated</h1>
          <p className="muted">
            {x.period.why} That is {x.daysLeft} days, up to and including {dayLong(x.period.lastDay)}. Calculated{' '}
            {new Date(x.computedAt).toLocaleString('en-GB', {
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
            })}
            .
          </p>
        </div>
        <a className="button" href={`#calculations/${x.calculationId}`}>
          See it as blocks
        </a>
      </div>
      <section className="card">
        <div className="row between">
          <div>
            <span className="eyebrow">Free to spend</span>
            <div className="hero small">{money(x.amount)}</div>
          </div>
          <p className="muted right">
            {x.amount > 0 ? (
              <>
                {money(x.perDay)} a day
                <br />
                for {x.daysLeft} days
              </>
            ) : (
              'Short until the period ends'
            )}
          </p>
        </div>
        <div
          className="fall"
          role="img"
          aria-label={`From ${money0(b.balance)} in your account to ${money0(x.amount)} free to spend, in ${rows.filter((r) => r.delta).length} steps.`}
        >
          {rows
            .filter((r) => r.delta !== 0 || r.key === 'balance')
            .map((r) => (
              <a
                className="fall-row"
                key={r.key}
                href={`#free-to-spend/${r.key}`}
                onClick={(e) => {
                  e.preventDefault();
                  const el = document.getElementById(`fts-${r.key}`) as HTMLDetailsElement | null;
                  if (el) {
                    el.open = true;
                    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }
                }}
              >
                <span>{r.label}</span>
                <i>
                  <b
                    className={r.delta >= 0 ? 'plus' : 'minus'}
                    style={{
                      left: `${pos(Math.min(r.before, r.after))}%`,
                      width: `${Math.max(0.6, pos(Math.max(r.before, r.after)) - pos(Math.min(r.before, r.after)))}%`,
                    }}
                  />
                </i>
                <em>
                  {r.delta < 0 ? '− ' : r.key === 'balance' ? '' : '+ '}
                  {money0(Math.abs(r.delta))}
                </em>
              </a>
            ))}
          <div className="fall-row total">
            <span>Free to spend</span>
            <i>
              <b
                className="total"
                style={{
                  left: `${pos(Math.min(0, x.amount))}%`,
                  width: `${Math.max(0.6, pos(Math.max(0, x.amount)) - pos(Math.min(0, x.amount)))}%`,
                }}
              />
            </i>
            <em>{money0(x.amount)}</em>
          </div>
        </div>
      </section>
      {rows.map((r) => (
        <details className="card explain" key={r.key} id={`fts-${r.key}`}>
          <summary>
            <span>
              <b>{r.label}</b>
              <span className="muted small">{r.how}</span>
            </span>
            <span className="num nowrap">
              {r.delta < 0 ? '− ' : ''}
              {money(Math.abs(r.delta))}
            </span>
          </summary>
          <div className="explain-body">{r.detail}</div>
        </details>
      ))}
      <p className="muted small">
        The totals are the ones stored with the last calculation; the lists underneath are read now with the same
        selection, so they add up to them. <a href="#home">Why it moved recently</a> is on Home.
      </p>
    </>
  );
}
