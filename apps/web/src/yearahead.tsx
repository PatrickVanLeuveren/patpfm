import { useState } from 'react';
import type { ChangeAhead, MonthAhead, YearAhead as YearAheadView } from '@patpfm/api-contract';
import { money0, month, monthYear } from './api';
import { ValueAxis, ticks, useWidth } from './charts';
import { useData } from './usedata';
import { rich, t } from './i18n';

const signed = (cents: number) => `${cents >= 0 ? '+' : '−'}${money0(Math.abs(cents))}`;

/**
 * What is left over per month, a year ahead: a bar per month (below the line when the month comes up
 * short), and where the plans of life events change it, a dash for a usual month. Points at a month
 * for how it adds up.
 */
function MonthsChart({ months, withPlans }: { months: MonthAhead[]; withPlans: boolean }) {
  const { ref, width: W } = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const height = 230;
  const values = months.flatMap((m) => [m.leftOver, m.usual]);
  const marks = ticks(Math.min(0, ...values), Math.max(0, ...values), 4, true);
  // The lowest line on or below the lowest value too, so a short month stays inside the scale.
  const stepV = marks.length > 1 ? marks[1] - marks[0] : 1;
  while (marks[0] > Math.min(0, ...values)) marks.unshift(marks[0] - stepV);
  const top = marks[marks.length - 1],
    bottom = marks[0];
  const compact = Math.max(Math.abs(top), Math.abs(bottom)) >= 1_000_000;
  const pad = { l: compact ? 48 : 58, r: 6, t: 26, b: 24 };
  const Y = (v: number) => pad.t + ((top - v) / (top - bottom || 1)) * (height - pad.t - pad.b);
  const step = (W - pad.l - pad.r) / months.length;
  const bw = Math.max(6, Math.min(28, step - 8));
  // The month an event first changes something carries its icon.
  const starts = new Map<number, string>();
  const seen = new Set<string>();
  months.forEach((m, i) =>
    m.plans.forEach((p) => {
      if (seen.has(p.eventId)) return;
      seen.add(p.eventId);
      starts.set(i, (starts.get(i) ?? '') + p.icon);
    }),
  );
  // The explanation stays inside the chart: half its width from either side.
  const TIP = Math.min(280, W - 16);
  const tipAt = (i: number) => Math.min(W - TIP / 2 - 4, Math.max(TIP / 2 + 4, pad.l + i * step + step / 2));
  const m = hover === null ? null : months[hover];
  return (
    <div className="chart" ref={ref}>
      <svg
        viewBox={`0 0 ${W} ${height}`}
        role="img"
        aria-label={t('Left over per month, {from} to {to}', {
          from: monthYear(months[0].month),
          to: monthYear(months[months.length - 1].month),
        })}
      >
        <ValueAxis marks={marks} Y={Y} x1={pad.l} x2={W - pad.r} compact={compact} />
        {months.map((mo, i) => {
          const x = pad.l + i * step + (step - bw) / 2;
          const y0 = Y(0),
            y1 = Y(mo.leftOver);
          const h = Math.max(mo.leftOver ? 2 : 0, Math.abs(y0 - y1));
          const r = Math.min(4, h, bw / 2);
          const up = mo.leftOver >= 0;
          // Rounded at the data end only, anchored on the zero line.
          const d = up
            ? `M${x},${y0} V${y0 - h + r} Q${x},${y0 - h} ${x + r},${y0 - h} H${x + bw - r} Q${x + bw},${y0 - h} ${x + bw},${y0 - h + r} V${y0} Z`
            : `M${x},${y0} V${y0 + h - r} Q${x},${y0 + h} ${x + r},${y0 + h} H${x + bw - r} Q${x + bw},${y0 + h} ${x + bw},${y0 + h - r} V${y0} Z`;
          const label =
            i === 0 || mo.month.endsWith('-01-01') ? `${month(mo.month)} ’${mo.month.slice(2, 4)}` : month(mo.month);
          return (
            <g
              key={mo.month}
              className="bar"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              tabIndex={0}
              aria-label={
                mo.leftOver < 0
                  ? t('{month}: short {amount}', { month: monthYear(mo.month), amount: money0(Math.abs(mo.leftOver)) })
                  : t('{month}: left over {amount}', {
                      month: monthYear(mo.month),
                      amount: money0(Math.abs(mo.leftOver)),
                    })
              }
            >
              <rect x={pad.l + i * step} y={0} width={step} height={height} fill="transparent" />
              <path
                d={d}
                className={up ? 'year-bar' : 'year-bar short'}
                opacity={hover === null || hover === i ? 1 : 0.35}
              />
              {withPlans && mo.plans.length > 0 && (
                <line x1={x - 3} x2={x + bw + 3} y1={Y(mo.usual)} y2={Y(mo.usual)} className="year-usual" />
              )}
              {starts.has(i) && (
                <text
                  x={x + bw / 2}
                  y={Math.min(Y(mo.leftOver), Y(mo.usual), y0) - 7}
                  textAnchor="middle"
                  fontSize={13}
                >
                  {starts.get(i)}
                </text>
              )}
              <text x={pad.l + i * step + step / 2} y={height - 7} textAnchor="middle" className="tick">
                {step >= 34 || i % 2 === 0 ? label : ''}
              </text>
            </g>
          );
        })}
      </svg>
      {m && (
        <div className="tip year-tip" style={{ left: tipAt(hover!), top: 0, width: TIP }}>
          <b>
            {m.leftOver < 0
              ? t('{month}: {amount} short', { month: monthYear(m.month), amount: money0(-m.leftOver) })
              : t('{month}: {amount} left over', { month: monthYear(m.month), amount: money0(m.leftOver) })}
          </b>
          <span>
            {t('Coming in')} {money0(m.income)}
          </span>
          <span>
            {t('Fixed costs')} −{money0(m.fixedCosts)}
          </span>
          <span>
            {t('Day-to-day')} −{money0(m.dayToDay)}
          </span>
          {m.plans.map((p) => (
            <span key={`${p.eventId}${p.key}`}>
              {p.icon} {p.name} <span style={{ whiteSpace: 'nowrap' }}>{signed(p.amount)}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** A change counted in the year ahead, as a line under the chart. */
function ChangeLine({ c }: { c: ChangeAhead }) {
  return (
    <li data-year-change={c.key}>
      <span aria-hidden>{c.icon}</span> {c.name}{' '}
      <b className={c.amount > 0 ? 'pos' : ''}>
        {c.every === 3
          ? t('{amount} a quarter', { amount: signed(c.amount) })
          : t('{amount} a month', { amount: signed(c.amount) })}
      </b>{' '}
      <span className="muted">
        {t('from {month}', { month: monthYear(c.from) })} · {c.event}
        {!c.own && ` · ${t('an example')}`}
      </span>
    </li>
  );
}

/**
 * The year ahead on Outlook: per month what a usual month leaves over, and what the plans of the
 * user's life events change from their day on. The amounts of the plans are set under Goals.
 */
export function YearAhead() {
  const { data } = useData<YearAheadView>('/outlook/year');
  if (!data) return null;
  const withPlans = data.changes.length > 0;
  return (
    <section className="card" data-year-ahead>
      <h2>{t('The year ahead')}</h2>
      <p className="muted">
        {t(
          'What a usual month leaves over: your regular income, minus your fixed costs and your usual day-to-day spending.',
        )}{' '}
        {withPlans
          ? t('With what your life events change, from the month they start.')
          : t('Plan a life event under Goals, such as moving in together or a baby, to see what it changes.')}
      </p>
      {withPlans && (
        <div className="legend small" aria-hidden>
          <span>
            <i className="year-swatch" /> {t('Left over with your plans')}
          </span>
          <span>
            <i className="year-dash" /> {t('A usual month')}
          </span>
        </div>
      )}
      <MonthsChart months={data.months} withPlans={withPlans} />
      {withPlans ? (
        <>
          <ul className="plain-list year-changes small">
            {data.changes.map((c) => (
              <ChangeLine key={`${c.eventId}${c.key}`} c={c} />
            ))}
          </ul>
          <p className="muted small">
            {t('These are plans, not payments: they are not in the projected balance or in free to spend.')}{' '}
            {rich('Set your own amounts under <a>Goals</a>.', { a: (text) => <a href="#goals">{text}</a> })}{' '}
            {t('Once a change has started, your own payments show it.')}
          </p>
        </>
      ) : (
        <p className="small">
          <a href="#goals">{t('Plan a life event ›')}</a>
        </p>
      )}
      <details className="small">
        <summary>{t('As a table')}</summary>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Month')}</th>
                <th className="num">{t('Coming in')}</th>
                <th className="num">{t('Fixed costs')}</th>
                <th className="num">{t('Day-to-day')}</th>
                {withPlans && <th className="num">{t('Your plans')}</th>}
                <th className="num">{t('Left over')}</th>
              </tr>
            </thead>
            <tbody>
              {data.months.map((m) => (
                <tr key={m.month}>
                  <td>{monthYear(m.month)}</td>
                  <td className="num">{money0(m.income)}</td>
                  <td className="num">−{money0(m.fixedCosts)}</td>
                  <td className="num">−{money0(m.dayToDay)}</td>
                  {withPlans && <td className="num">{m.plans.length ? signed(m.leftOver - m.usual) : ''}</td>}
                  <td className="num">{m.leftOver < 0 ? `−${money0(-m.leftOver)}` : money0(m.leftOver)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
