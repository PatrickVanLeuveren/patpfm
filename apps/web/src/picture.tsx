import { AddProducts } from './productstart';
import { LifeEvents } from './lifeevents';
import { useState } from 'react';
import { axisMoney, ticks, useWidth } from './charts';
import { day, money0, month, monthYear } from './api';
import { useData } from './usedata';
import { InlineMoney } from './inline';

/**
 * Your whole financial situation over time. It shows numbers and trends and leaves the verdict
 * out: a difference is written with its sign, never in a colour that says good or bad.
 */

interface Series {
  name: string;
  color: string;
  values: number[];
  strong?: boolean;
}
const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const signed = (cents: number) => `${cents > 0 ? '+' : cents < 0 ? '−' : ''}${money0(Math.abs(cents))}`;
/**
 * Months along the bottom, euros up the side, one scale. Lines for levels and flows, columns for a
 * single series around zero. Pointing at a month (or the arrow keys) reads every series for it;
 * the same numbers are in the table under the chart.
 */
function Trend({
  months,
  series,
  kind = 'lines',
  label,
  height = 230,
  note,
}: {
  months: string[];
  series: Series[];
  kind?: 'lines' | 'columns';
  label: string;
  height?: number;
  note?: string;
}) {
  const { ref, width } = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const n = months.length;
  const all = series.flatMap((s) => s.values);
  const lo0 = Math.min(0, ...all),
    hi0 = Math.max(1, ...all);
  const marks = ticks(lo0, hi0);
  const lo = Math.min(lo0, marks[0]),
    hi = Math.max(hi0, marks[marks.length - 1]);
  const compact = Math.max(Math.abs(lo), Math.abs(hi)) >= 1_000_000;
  const pad = { l: compact ? 46 : 54, r: 12, t: 10, b: 24 };
  const slot = (width - pad.l - pad.r) / Math.max(1, kind === 'columns' ? n : n - 1);
  const X = (i: number) => (kind === 'columns' ? pad.l + slot * (i + 0.5) : pad.l + slot * i);
  const Y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (height - pad.t - pad.b);
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((width - pad.l) / 56))));
  const at = (clientX: number, box: DOMRect) =>
    Math.max(
      0,
      Math.min(
        n - 1,
        kind === 'columns'
          ? Math.floor((clientX - box.left - pad.l) / slot)
          : Math.round((clientX - box.left - pad.l) / slot),
      ),
    );
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setHover((h) => Math.max(0, Math.min(n - 1, (h ?? n - 1) + (e.key === 'ArrowRight' ? 1 : -1))));
    }
    if (e.key === 'Escape') setHover(null);
  };
  const bar = Math.max(3, Math.min(24, slot - 2));
  const column = (v: number, i: number) => {
    const x = X(i) - bar / 2,
      y0 = Y(0),
      y1 = Y(v),
      h = Math.abs(y1 - y0),
      r = Math.min(4, bar / 2, h);
    if (h < 0.5) return null;
    // Square at the baseline, rounded at the data end.
    const d =
      v >= 0
        ? `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + bar - r} Q${x + bar},${y1} ${x + bar},${y1 + r} V${y0} Z`
        : `M${x},${y0} V${y1 - r} Q${x},${y1} ${x + r},${y1} H${x + bar - r} Q${x + bar},${y1} ${x + bar},${y1 - r} V${y0} Z`;
    return <path key={i} d={d} fill={series[0].color} opacity={hover === null || hover === i ? 1 : 0.55} />;
  };
  return (
    <div className="pic-chart">
      {series.length > 1 && (
        <div className="pic-legend">
          {series.map((s) => (
            <span key={s.name}>
              <i className={kind === 'lines' ? 'key-line' : 'key-box'} style={{ background: s.color }} />
              {s.name} <b>{money0(s.values[hover ?? n - 1])}</b>
            </span>
          ))}
          <span className="muted">
            {hover === null ? (kind === 'lines' ? 'latest' : monthYear(months[n - 1])) : monthYear(months[hover])}
          </span>
        </div>
      )}
      <div ref={ref} className="pic-plot">
        <svg
          width={width}
          height={height}
          role="img"
          tabIndex={0}
          aria-label={`${label}. Use the arrow keys to read a month; the table below has every value.`}
          onPointerMove={(e) => setHover(at(e.clientX, e.currentTarget.getBoundingClientRect()))}
          onPointerLeave={() => setHover(null)}
          onKeyDown={key}
          onBlur={() => setHover(null)}
        >
          {marks.map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={width - pad.r} y1={Y(v)} y2={Y(v)} className={v === 0 ? 'pic-axis' : 'pic-grid'} />
              <text x={pad.l - 8} y={Y(v) + 4} textAnchor="end" className="pic-tick">
                {axisMoney(v, compact)}
              </text>
            </g>
          ))}
          {months.map(
            (m, i) =>
              (i % every === 0 || i === n - 1) &&
              (i === n - 1 || n - 1 - i >= every * 0.6) && (
                <text
                  key={m}
                  x={X(i)}
                  y={height - 6}
                  textAnchor={i === n - 1 && kind === 'lines' ? 'end' : 'middle'}
                  className="pic-tick"
                >
                  {month(m)}
                  {m.slice(5, 7) === '01' || i === 0 ? ` ’${m.slice(2, 4)}` : ''}
                </text>
              ),
          )}
          {hover !== null && kind === 'lines' && (
            <line x1={X(hover)} x2={X(hover)} y1={pad.t} y2={height - pad.b} className="pic-cross" />
          )}
          {kind === 'columns'
            ? series[0].values.map(column)
            : series.map((s) => (
                <path
                  key={s.name}
                  d={s.values.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={s.strong ? 2.5 : 2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ))}
          {kind === 'lines' &&
            series.map((s) => (
              <circle
                key={s.name}
                cx={X(hover ?? n - 1)}
                cy={Y(s.values[hover ?? n - 1])}
                r={4.5}
                fill={s.color}
                className="pic-dot"
              />
            ))}
        </svg>
        {hover !== null && (
          <div className="pic-tip" style={{ left: Math.max(70, Math.min(width - 70, X(hover))) }} role="status">
            <span className="muted">{monthYear(months[hover])}</span>
            {series.map((s) => (
              <span key={s.name}>
                <i className="key-line" style={{ background: s.color }} />
                <b>{money0(s.values[hover])}</b> {s.name}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="row between pic-foot">
        <span className="muted small">{note}</span>
        <button className="link small" aria-expanded={table} onClick={() => setTable(!table)}>
          {table ? 'Hide the table' : 'Show as a table'}
        </button>
      </div>
      {table && (
        <div className="pic-table">
          <table>
            <thead>
              <tr>
                <th>Month</th>
                {series.map((s) => (
                  <th key={s.name} className="right">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {months
                .map((m, i) => (
                  <tr key={m}>
                    <td>{monthYear(m)}</td>
                    {series.map((s) => (
                      <td key={s.name} className="right num">
                        {money0(s.values[i])}
                      </td>
                    ))}
                  </tr>
                ))
                .reverse()}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** A small line without axes: the shape of a series, next to its numbers. */
function Spark({ values }: { values: number[] }) {
  const W = 96,
    H = 26,
    hi = Math.max(1, ...values);
  const pts = values.map(
    (v, i) =>
      `${(2 + (i / Math.max(1, values.length - 1)) * (W - 4)).toFixed(1)},${(H - 3 - (v / hi) * (H - 6)).toFixed(1)}`,
  );
  return (
    <svg className="pic-spark" width={W} height={H} aria-hidden="true">
      <polyline points={pts.join(' ')} fill="none" strokeWidth={1.5} strokeLinejoin="round" />
    </svg>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="card stat pic-tile">
      <span>{label}</span>
      <b>{value}</b>
      <small className="muted">{note}</small>
    </div>
  );
}

const RANGES: [number, string][] = [
  [6, '6 months'],
  [12, '1 year'],
  [24, '2 years'],
];

export function Picture({ products }: { products?: { mortgage: boolean; investment: boolean } }) {
  const { data, error } = useData<any>('/picture');
  const prefs = useData<any>('/preferences');
  const [range, setRange] = useState(12);
  if (!data) return <p className={error ? 'error' : 'muted'}>{error ?? 'Loading…'}</p>;
  const total = data.months.length,
    full = total - 1;
  if (full < 1)
    return (
      <>
        <div className="page-head">
          <div>
            <h1>Your financial picture</h1>
          </div>
        </div>
        <section className="card">
          <p className="muted">
            There is no complete month of transactions yet. The picture builds up as months come in.
          </p>
        </section>
      </>
    );
  const span = Math.min(range, full);
  // Flows over complete months only; levels up to today.
  const flow = <T,>(xs: T[]): T[] => xs.slice(full - span, full),
    level = <T,>(xs: T[]): T[] => xs.slice(total - span - 1);
  const fMonths = flow<string>(data.months),
    lMonths = level<string>(data.months);
  const income = flow<number>(data.income),
    spending = flow<number>(data.spending),
    kept = income.map((v, i) => v - spending[i]);
  const sum = (xs: number[]) => xs.reduce((s, v) => s + v, 0);
  const aim = prefs.data?.fields.find((f: any) => f.key === 'savingsRateTarget')?.value as number | undefined;
  const keptRate = sum(income) > 0 ? Math.round((sum(kept) / sum(income)) * 100) : null;
  const w = data.worth as Record<string, number[]>,
    worthNow = w.total[total - 1],
    worthThen = level(w.total)[0];
  const half = Math.floor(span / 2);
  const late = (xs: number[]) => avg(xs.slice(span - half)),
    early = (xs: number[]) => avg(xs.slice(span - 2 * half, span - half));
  const halves =
    half >= 1
      ? half === 1
        ? ['Last month', 'The month before']
        : [`Last ${half} months`, `${half} months before`]
      : null;
  const cats = data.categories
    .map((c: any) => ({ ...c, s: flow(c.spending) }))
    .filter((c: any) => c.s.some((v: number) => v > 0))
    .map((c: any) => ({ ...c, now: late(c.s), was: early(c.s) }))
    .sort((a: any, b: any) => b.now - a.now);
  const other = level(w.other).some((v: number) => v !== 0);
  const invested = (level(w.invested ?? []) as number[]).some((v) => v !== 0);
  const g = data.goalTotals;
  const savedLately = avg(flow<number>(data.saved).slice(-Math.min(6, span)));
  const savingsNow = w.savings[total - 1];
  const inGoals = Math.min(g.balance, Math.max(0, savingsNow));
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Your financial picture</h1>
          <p className="muted">
            What you have, what comes in and what goes out, month by month, with your goals next to it. The numbers and
            the trends as they are.
          </p>
        </div>
      </div>
      <div className="row pic-filter">
        <div className="seg" role="group" aria-label="Period">
          {RANGES.filter(([m], i) => i === 0 || full >= m || full > RANGES[i - 1][0]).map(([m, name]) => (
            <button key={m} className={range === m ? 'on' : ''} aria-pressed={range === m} onClick={() => setRange(m)}>
              {name}
            </button>
          ))}
        </div>
        <span className="muted small">
          {monthYear(fMonths[0])} to {monthYear(fMonths[span - 1])}
          {span < range ? ` · that is all there is` : ''} · this month so far counts for what you have, not for in and
          out
        </span>
      </div>

      <div className="stats">
        <Tile
          label="Everything together, today"
          value={money0(worthNow)}
          note={`${signed(worthNow - worthThen)} since the end of ${monthYear(lMonths[0])}`}
        />
        <Tile
          label="Comes in per month"
          value={money0(avg(income))}
          note={`from ${money0(Math.min(...income))} to ${money0(Math.max(...income))}`}
        />
        <Tile
          label="Goes out per month"
          value={money0(avg(spending))}
          note={`from ${money0(Math.min(...spending))} to ${money0(Math.max(...spending))}`}
        />
        <Tile
          label="Difference per month"
          value={signed(avg(kept))}
          note={avg(income) > 0 ? `${Math.round((avg(kept) / avg(income)) * 100)}% of what came in` : 'nothing came in'}
        />
      </div>

      <section className="card">
        <h2>What you have</h2>
        <p className="muted small">
          The balance of your accounts at the end of each month, up to today.
          {invested
            ? ' Investments count at what you put in, because the bank shows the deposits and not their value.'
            : ''}
        </p>
        <Trend
          months={lMonths}
          label="Balance of your accounts at the end of each month"
          note={`Worked back from today's balances and your transactions.${invested ? ' Investments: what went to the provider minus what came back.' : ''}`}
          series={[
            { name: 'Everything together', color: 'var(--text)', values: level(w.total), strong: true },
            { name: 'Savings accounts', color: 'var(--s1)', values: level(w.savings) },
            { name: 'Payment accounts', color: 'var(--s2)', values: level(w.payment) },
            ...(invested ? [{ name: 'Investments (put in)', color: 'var(--s3)', values: level(w.invested) }] : []),
            ...(other ? [{ name: 'Cards and other', color: 'var(--muted)', values: level(w.other) }] : []),
          ]}
        />
      </section>

      <LifeEvents hasMortgage={!!products?.mortgage} />

      <AddProducts products={products} />

      <div className="grid2">
        <section className="card">
          <h2>In and out</h2>
          <p className="muted small">
            What came in and what went out per month. Money between your own accounts is left out.
          </p>
          <Trend
            months={fMonths}
            label="Income and spending per month"
            series={[
              { name: 'Came in', color: 'var(--s3)', values: income },
              { name: 'Went out', color: 'var(--s4)', values: spending },
            ]}
          />
        </section>
        <section className="card">
          <h2>The difference, month by month</h2>
          <p className="muted small">
            What came in minus what went out. Above the line more came in, below it more went out.
          </p>
          <Trend
            months={fMonths}
            kind="columns"
            label="Income minus spending per month"
            series={[{ name: 'Difference', color: 'var(--mark)', values: kept }]}
            note={`More came in than went out in ${kept.filter((v: number) => v > 0).length} of ${span} months.`}
          />
          {keptRate !== null && aim !== undefined && (
            <div
              className={`kept-aim ${keptRate >= aim ? 'ok' : 'under'}`}
              data-kept-aim
              role="group"
              aria-label="What you kept against what you aim for"
            >
              <div
                className="kept-bar"
                role="img"
                aria-label={`You kept ${keptRate}% of what came in; you aim for ${aim}%`}
              >
                <i style={{ width: `${Math.max(0, Math.min(100, (keptRate / Math.max(aim, keptRate, 1)) * 100))}%` }} />
                {aim > 0 && <u style={{ left: `${Math.min(100, (aim / Math.max(aim, keptRate, 1)) * 100)}%` }} />}
              </div>
              <p className="small">
                Over {span === 1 ? 'this month' : `these ${span} months`} you kept <b>{keptRate}%</b> of what came in
                {keptRate < 0 ? ': more went out than came in' : ''}. You aim for{' '}
                <InlineMoney
                  prefKey="savingsRateTarget"
                  label="the savings rate you aim for"
                  kind="percentage"
                  value={aim}
                  onSaved={prefs.reload}
                />{' '}
                <span className="status-word">
                  {keptRate >= aim ? '✓ on or above your aim' : `${aim - keptRate} points below your aim`}
                </span>
              </p>
            </div>
          )}
        </section>
      </div>

      <section className="card">
        <h2>Where it goes</h2>
        <p className="muted small">
          Spending per category
          {halves
            ? `: the average per month in the ${halves[0].toLowerCase()} next to the ${halves[1].toLowerCase()}`
            : ''}
          . The line shows the months of this period.
        </p>
        <table className="pic-cats">
          <thead>
            <tr>
              <th>Category</th>
              <th>This period</th>
              {halves && (
                <>
                  <th className="right">{halves[0]}</th>
                  <th className="right wide">{halves[1]}</th>
                  <th className="right">Difference</th>
                </>
              )}
              <th className="right wide">Share</th>
            </tr>
          </thead>
          <tbody>
            {cats.map((c: any) => (
              <tr key={c.id}>
                <td>
                  <b>
                    {c.icon} {c.name}
                  </b>
                </td>
                <td data-label="This period">
                  <Spark values={c.s} />
                </td>
                {halves && (
                  <>
                    <td data-label={halves[0]} className="right num">
                      {money0(c.now)}
                    </td>
                    <td className="right num muted wide">{money0(c.was)}</td>
                    <td data-label="Difference" className="right num">
                      {Math.abs(c.now - c.was) < 500
                        ? '—'
                        : `${c.now > c.was ? '▲' : '▼'} ${money0(Math.abs(c.now - c.was))}`}
                    </td>
                  </>
                )}
                <td className="right num muted wide">{Math.round((avg(c.s) / Math.max(1, avg(spending))) * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {data.goals.length > 0 && (
        <section className="card" data-picture-goals>
          <h2>Your goals in this picture</h2>
          <p className="muted small">
            {data.goals.length === 1 ? 'Your goal asks' : `Together your ${data.goals.length} goals ask`}{' '}
            {money0(g.neededPerMonth)} a month from here. Over the last {Math.min(6, span)} months about{' '}
            {money0(Math.abs(savedLately))} a month {savedLately >= 0 ? 'went into' : 'came out of'} your savings, and
            the difference between in and out was {signed(avg(kept.slice(-Math.min(6, span))))} a month.
          </p>
          {savingsNow > 0 && (
            <div
              className="pic-split"
              role="img"
              aria-label={`Of ${money0(savingsNow)} in savings, ${money0(inGoals)} is in goals and ${money0(savingsNow - inGoals)} is not.`}
            >
              <div className="pic-split-bar">
                <i style={{ width: `${(inGoals / savingsNow) * 100}%`, background: 'var(--s1)' }} />
                <i style={{ flex: 1, background: 'var(--muted)', opacity: 0.45 }} />
              </div>
              <div className="row between small">
                <span>
                  <i className="key-box" style={{ background: 'var(--s1)' }} />
                  In goals <b>{money0(inGoals)}</b>
                </span>
                <span>
                  <i className="key-box" style={{ background: 'var(--muted)', opacity: 0.45 }} />
                  Savings without a goal <b>{money0(savingsNow - inGoals)}</b>
                </span>
              </div>
            </div>
          )}
          <div className="pic-goals">
            {data.goals.map((x: any) => (
              <a className="pic-goal" key={x.id} href="#goals">
                <span className="pic-goal-name">
                  <b>{x.name}</b>
                  <span className="muted small">
                    {' '}
                    · by {day(x.targetDate)} {x.targetDate.slice(0, 4)}
                  </span>
                </span>
                <span className="pic-goal-track" title={`An even pace would be at ${money0(x.expectedByNow)} today`}>
                  <i style={{ width: `${Math.min(100, x.progress)}%` }} />
                  <em style={{ left: `${Math.min(100, (x.expectedByNow / Math.max(1, x.target)) * 100)}%` }} />
                </span>
                <span className="pic-goal-fig">
                  <b>{money0(x.balance)}</b> of {money0(x.target)}{' '}
                  <span className="muted">· {Math.round(x.progress)}%</span>
                </span>
                <span className="muted small pic-goal-note">
                  {x.neededPerMonth > 0 ? `${money0(x.neededPerMonth)} a month from here` : 'reached'} · an even pace is
                  at {money0(x.expectedByNow)} today (the mark)
                </span>
              </a>
            ))}
          </div>
        </section>
      )}

      <section className="card" data-picture-facts>
        <h2>What stands out</h2>
        <p className="muted small">Read from all the months there are, whatever period is chosen above.</p>
        <ul className="pic-facts">
          {data.facts.map((f: string, i: number) => (
            <li key={i}>{f}</li>
          ))}
        </ul>
      </section>
    </>
  );
}
