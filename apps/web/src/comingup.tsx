import { useState, type ReactNode } from 'react';
import { addDaysTo, day, dayLong, money, money0 } from './api';
import { Swipe } from './ftsviews';
import { plural, t } from './i18n';

/** What Home knows of a payment or an income that is expected. */
export interface Expected {
  id: string;
  date: string;
  amount: number;
  name: string;
  icon: string;
  /** Set for money moved between own accounts: it neither comes in nor goes out. */
  between?: { from: string; to: string } | null;
}

/** How many the list shows before "show all". */
const FIRST = 6;
const DAYS = 30;

const sum = (items: Expected[]) => items.reduce((total, i) => total + Math.abs(i.amount), 0);

/** One payment or income; `dated` is false where the day is said above it already. */
function Line({ i, dated = true }: { i: Expected; dated?: boolean }) {
  return (
    <li className="row between">
      <span>
        <span aria-hidden="true">{i.icon}</span> <b>{i.name}</b>
        {dated && <div className="muted small">{dayLong(i.date)}</div>}
      </span>
      <b className={i.amount > 0 ? 'coming-amount pos' : 'coming-amount'}>
        {i.amount > 0 ? '+' : '−'}
        {money(Math.abs(i.amount))}
      </b>
    </li>
  );
}

/** The two totals and what is left of them, as one sentence. */
function Net({ coming, going }: { coming: number; going: number }) {
  const net = coming - going;
  return (
    <p className="small coming-net" data-coming-net>
      {net >= 0
        ? t('In the next 30 days {amount} more comes in than goes out.', { amount: money0(net) })
        : t('In the next 30 days {amount} more goes out than comes in.', { amount: money0(-net) })}
    </p>
  );
}

/** Two columns: what comes in and what goes out, each with its total. */
function Sides({ incomes, bills }: { incomes: Expected[]; bills: Expected[] }) {
  const side = (title: string, items: Expected[], empty: string, key: string) => (
    <div className="coming-side" data-coming-side={key}>
      <div className="row between coming-head">
        <span className="muted small">{title}</span>
        <b className={key === 'in' ? 'pos' : ''}>{money0(sum(items))}</b>
      </div>
      {items.length ? (
        <ul>
          {items.map((i) => (
            <Line key={i.id} i={i} />
          ))}
        </ul>
      ) : (
        <p className="muted small">{empty}</p>
      )}
    </div>
  );
  return (
    <>
      <div className="coming-sides">
        {side(t('Coming in'), incomes, t('No income expected in the next 30 days.'), 'in')}
        {side(t('Going out'), bills, t('No payments expected in the next 30 days.'), 'out')}
      </div>
      <Net coming={sum(incomes)} going={sum(bills)} />
    </>
  );
}

/** The next thirty days as a strip: a bar up for what comes in, a bar down for what goes out; a day opens what is on it. */
function Days({ today, incomes, bills }: { today: string; incomes: Expected[]; bills: Expected[] }) {
  const days = Array.from({ length: DAYS + 1 }, (_, n) => {
    const date = addDaysTo(today, n);
    const on = (items: Expected[]) => items.filter((i) => i.date === date);
    return { date, incomes: on(incomes), bills: on(bills), coming: sum(on(incomes)), going: sum(on(bills)) };
  });
  const busy = days.filter((d) => d.coming || d.going);
  const [picked, setPicked] = useState(busy[0]?.date ?? today);
  const open = days.find((d) => d.date === picked) ?? days[0];
  const max = Math.max(1, ...days.map((d) => Math.max(d.coming, d.going)));
  // The root keeps a small payment visible next to a salary.
  const height = (v: number) => (v ? `${Math.max(8, Math.sqrt(v / max) * 100)}%` : '0');
  return (
    <>
      <div className="coming-days" role="group" aria-label={t('The next 30 days, day by day')} data-coming-days>
        {days.map((d) => (
          <button
            key={d.date}
            className={`${d.date === picked ? 'on' : ''}${d.coming || d.going ? '' : ' none'}`}
            aria-pressed={d.date === picked}
            aria-label={
              d.coming || d.going
                ? t('{date}: {coming} comes in, {going} goes out', {
                    date: dayLong(d.date),
                    coming: money0(d.coming),
                    going: money0(d.going),
                  })
                : t('{date}: nothing expected', { date: dayLong(d.date) })
            }
            onClick={() => setPicked(d.date)}
          >
            <span className="up">
              <i style={{ height: height(d.coming) }} />
            </span>
            <span className="down">
              <i style={{ height: height(d.going) }} />
            </span>
          </button>
        ))}
      </div>
      <div className="row between muted small coming-axis" aria-hidden="true">
        <span>{t('today')}</span>
        <span>{day(addDaysTo(today, 15))}</span>
        <span>{day(addDaysTo(today, DAYS))}</span>
      </div>
      <p className="small coming-legend" aria-hidden="true">
        <i className="up" /> {t('comes in')} <i className="down" /> {t('goes out')}
      </p>
      <div className="coming-open" aria-live="polite" data-coming-open={open.date}>
        <b>{dayLong(open.date)}</b>
        {open.incomes.length + open.bills.length ? (
          <ul>
            {[...open.incomes, ...open.bills].map((i) => (
              <Line key={i.id} i={i} dated={false} />
            ))}
          </ul>
        ) : (
          <p className="muted small">{t('Nothing expected on this day.')}</p>
        )}
      </div>
      <Net coming={sum(incomes)} going={sum(bills)} />
    </>
  );
}

/**
 * Coming up on Home: the payments and the incomes expected in the next 30 days, shown three ways.
 * The list is the one with every detail; `list` draws it, so this file needs nothing of the pages.
 */
export function ComingUp({
  items,
  today,
  list,
  empty,
}: {
  items: Expected[];
  today: string;
  list: (items: Expected[]) => ReactNode;
  empty: ReactNode;
}) {
  const [all, setAll] = useState(false);
  if (!items.length) return <>{empty}</>;
  // Money moved between own accounts is in the list, and in neither total.
  const real = items.filter((i) => !i.between);
  const incomes = real.filter((i) => i.amount > 0);
  const bills = real.filter((i) => i.amount < 0);
  return (
    <Swipe
      id="coming"
      label={t('Ways to show what is coming up')}
      views={[
        {
          key: 'list',
          name: t('List'),
          body: (
            <>
              <p className="small coming-totals" data-coming-totals>
                <span className="pos">{t('{amount} coming in', { amount: money0(sum(incomes)) })}</span> ·{' '}
                {t('{amount} going out', { amount: money0(sum(bills)) })}
              </p>
              {list(all ? items : items.slice(0, FIRST))}
              {items.length > FIRST && (
                <button className="link" onClick={() => setAll(!all)} aria-expanded={all} data-coming-all>
                  {all ? t('Show fewer') : plural(items.length - FIRST, 'Show {n} more', 'Show {n} more', {})}
                </button>
              )}
            </>
          ),
        },
        { key: 'sides', name: t('In and out'), body: <Sides incomes={incomes} bills={bills} /> },
        { key: 'days', name: t('Per day'), body: <Days today={today} incomes={incomes} bills={bills} /> },
      ]}
    />
  );
}
