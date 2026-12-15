import type { ReactNode } from 'react';
import { AccountLine } from './accounts';
import { day, dayLong, money, money0, monthYear } from './api';
import { useData } from './usedata';
import { Amount, Loading } from './pages';
import { locale, plural, rich, t } from './i18n';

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
                  {i.nominal ? ` · ${t('moved from {date}', { date: day(i.nominal) })}` : ''}
                  {' · '}
                  {i.seriesId
                    ? i.seenTwice
                      ? t('predicted from two payments so far')
                      : t('predicted from its pattern')
                    : i.source === 'one_off'
                      ? t('planned by you')
                      : t('announced by the bank')}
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
      label: t('In your account'),
      delta: b.balance,
      how: t('The balances of the accounts that count for free to spend, added up.'),
      detail: (
        <>
          {x.accounts
            .filter((a: any) => a.counted)
            .map((a: any) => (
              <AccountLine key={a.id} a={a} />
            ))}
          {x.accounts.some((a: any) => !a.counted) && (
            <p className="muted small">
              {t('Not counted: {accounts}.', {
                accounts: x.accounts
                  .filter((a: any) => !a.counted)
                  .map((a: any) => `${a.name} (${money0(a.balance)})`)
                  .join(', '),
              })}{' '}
              {t('Savings and other accounts stay out unless you include them under Admin.')}
            </p>
          )}
        </>
      ),
    },
    {
      key: 'income',
      label: t('Still coming in'),
      delta: b.expectedIncome,
      how: t('Income that is expected before {date}.', { date: day(x.period.end) }),
      detail: items(x.income, t('No income is expected before the period ends.')),
    },
    {
      key: 'payments',
      label: t('Bills on the way'),
      delta: -b.expectedPayments,
      how: t('Recurring and announced payments up to and including {date}.', { date: day(x.period.lastDay) }),
      detail: items(x.payments, t('No payments are expected in this period.')),
    },
    {
      key: 'daytoday',
      label: t('Everyday spending'),
      delta: -b.dayToDay,
      how: (
        <>
          {plural(x.dayToDay.days, '{amount} a day × {n} day.', '{amount} a day × {n} days.', {
            amount: money(x.dayToDay.perDay),
          })}{' '}
          {t(
            'The amount per day is the middle one of your last six months, without transfers and fixed costs: recurring payments, and payments for housing, phone, insurance, childcare, loans, taxes and subscriptions.',
          )}
        </>
      ),
      detail: (
        <table>
          <thead>
            <tr>
              <th>{t('Month')}</th>
              <th className="right">{t('Everyday spending')}</th>
              <th className="right">{t('Per day')}</th>
            </tr>
          </thead>
          <tbody>
            {x.dayToDay.months.map((m: any) => (
              <tr key={m.month} className={middle.includes(m) ? 'picked' : ''}>
                <td>
                  {monthYear(m.month)}
                  {middle.includes(m) && (
                    <span className="tag">
                      {middle.length > 1 ? t('one of the two in the middle') : t('the middle one')}
                    </span>
                  )}
                  {!m.used && (
                    <span className="muted small">
                      {' · '}
                      {m.partial ? t('only part of this month is in your bank data') : t('no data')}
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
      label: t('Set aside for goals'),
      delta: -b.goals,
      how:
        x.goals.payday && x.goals.payday.status !== 'open' && x.goals.items.length
          ? x.goals.payday.status === 'done'
            ? t('You already moved the amounts for the payday of {date}, so nothing is kept apart now.', {
                date: day(x.goals.payday.date),
              })
            : t('You already skipped the amounts for the payday of {date}, so nothing is kept apart now.', {
                date: day(x.goals.payday.date),
              })
          : t('The monthly amounts of your goals, kept apart until you have moved them after payday.'),
      detail: !x.goals.items.length ? (
        <p className="muted">
          {rich('No goal has a monthly amount. <a>Goals ›</a>', { a: (text) => <a href="#goals">{text}</a> })}
        </p>
      ) : (
        <table>
          <tbody>
            {x.goals.items.map((g: any) => (
              <tr key={g.id}>
                <td>🎯 {g.name}</td>
                <td className="right num">{t('{amount} a month', { amount: money(g.monthly) })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ),
    },
    {
      key: 'bills',
      label: t('Set aside for yearly bills'),
      delta: -b.bills,
      how: x.bills.smoothing
        ? t(
            'For each quarterly to yearly bill: the part of its cycle that has passed. A bill that is due in this period is already under "Bills on the way".',
          )
        : t('Bill smoothing is off, so nothing is put by. You can switch it on under Preferences.'),
      detail: !x.bills.items.length ? (
        <p className="muted">
          {x.bills.smoothing ? (
            t('No quarterly to yearly bills found.')
          ) : (
            <a href="#preferences">{t('Preferences ›')}</a>
          )}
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
                    {money0(i.amount)} · {i.next ? t('next {date}', { date: day(i.next) }) : t('next unknown')}
                    {i.dueThisPeriod ? ` · ${t('due this period')}` : ''}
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
      label: t('Safety buffer'),
      delta: -b.buffer,
      how: t('The amount you always want to keep. You set it yourself.'),
      detail: (
        <p>
          <a href="#preferences">{t('Change it under Preferences ›')}</a>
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
          {t('‹ Home')}
        </a>
      </p>
      <div className="page-head">
        <div>
          <h1>{t('How free to spend is calculated')}</h1>
          <p className="muted">
            {x.period.why}{' '}
            {plural(
              x.daysLeft,
              'That is {n} day, up to and including {date}.',
              'That is {n} days, up to and including {date}.',
              { date: dayLong(x.period.lastDay) },
            )}{' '}
            {t('Calculated {moment}.', {
              moment: new Date(x.computedAt).toLocaleString(locale, {
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              }),
            })}
          </p>
        </div>
        <a className="button" href={`#calculations/${x.calculationId}`}>
          {t('See it as blocks')}
        </a>
      </div>
      <section className="card">
        <div className="row between">
          <div>
            <span className="eyebrow">{t('Free to spend')}</span>
            <div className="hero small">{money(x.amount)}</div>
          </div>
          <p className="muted right">
            {x.amount > 0 ? (
              <>
                {t('{amount} a day', { amount: money(x.perDay) })}
                <br />
                {plural(x.daysLeft, 'for {n} day', 'for {n} days')}
              </>
            ) : (
              t('Short until the period ends')
            )}
          </p>
        </div>
        <div
          className="fall"
          role="img"
          aria-label={plural(
            rows.filter((r) => r.delta).length,
            'From {balance} in your account to {amount} free to spend, in {n} step.',
            'From {balance} in your account to {amount} free to spend, in {n} steps.',
            { balance: money0(b.balance), amount: money0(x.amount) },
          )}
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
            <span>{t('Free to spend')}</span>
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
        {t(
          'The totals are the ones stored with the last calculation; the lists underneath are read now with the same selection, so they add up to them.',
        )}{' '}
        {rich('<a>Why it moved recently</a> is on Home.', { a: (text) => <a href="#home">{text}</a> })}
      </p>
    </>
  );
}
