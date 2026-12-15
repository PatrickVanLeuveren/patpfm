import { useEffect, useState } from 'react';
import { api, day, money, money0 } from './api';
import { euros } from './mortgage';
import { payLink } from './paylink';
import { axisMoney, ticks, useWidth } from './charts';
import { useData } from './usedata';
import { Loading } from './pages';
import { StartProduct } from './productstart';
import { locale, plural, rich, t } from './i18n';

const TYPE: Record<string, string> = {
  annuity: t('annuity'),
  linear: t('linear'),
  interest_only: t('interest only'),
  savings: t('savings mortgage'),
};
/** The series colours in a fixed order: the first part always gets the first colour. */
const COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)'];
const pct = (p: number) => `${p.toLocaleString(locale, { maximumFractionDigits: 2 })}%`;
const yearOf = (y: number | null) => (y === null ? t('Now') : t('End of {year}', { year: y }));

interface Part {
  id: string;
  name: string;
  type: string;
  balance: number;
  payment: number;
  ratePct: number;
  fixedUntil: string;
  newRatePct: number | null;
  repaidOn: string | null;
  leftAtEnd: number;
  endDate: string | null;
  example: boolean;
  simulated: boolean;
  interestYear: number;
  savings: { balance: number; target: number; targetDate: string } | null;
  view: any;
}
interface Year {
  year: number | null;
  balances: Record<string, number>;
  total: number;
  savings: number;
  interest: number;
  repaid: number;
  ltv: number | null;
}

/** The Mortgage page: every loan part, what is left of it, and how it comes down year by year. */
export function MortgagePage() {
  const { data, error, reload } = useData<any>('/mortgage');
  if (!data) return <Loading error={error} />;
  const parts: Part[] = data.parts,
    totals = data.totals;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t('Your mortgage')}</h1>
          <p className="muted">
            {t(
              'Every loan part, what is still to repay and how it comes down, worked out from your payments and the figures you filled in.',
            )}
          </p>
        </div>
      </div>
      {!parts.length ? (
        <NoMortgage />
      ) : (
        <>
          <div className="stats" data-mortgage-totals>
            <Tile
              label={t('Still to repay')}
              value={money0(totals.balance)}
              note={
                totals.savings
                  ? t('{saved} saved towards it: {net} net', { saved: money0(totals.savings), net: money0(totals.net) })
                  : plural(parts.length, 'one part', '{n} parts')
              }
            />
            <Tile
              label={t('Each month')}
              value={money0(totals.payment)}
              note={t(
                totals.savings
                  ? '{interest} interest · {repayment} repaid or saved'
                  : '{interest} interest · {repayment} repaid',
                { interest: money0(totals.interest), repayment: money0(totals.repayment) },
              )}
            />
            <Tile
              label={t('Mortgage-free')}
              value={totals.freeOn ? monthYear(totals.freeOn) : '—'}
              note={
                totals.freeOn
                  ? t('in {time}', { time: yearsFrom(data.today, totals.freeOn) })
                  : t('a part is not repaid by its payments')
              }
            />
            <Tile
              label={t('Interest, next 12 months')}
              value={money0(parts.reduce((x, p) => x + p.interestYear, 0))}
              note={t('before any tax relief')}
            />
          </div>
          <HomeCard home={data.home} suggest={data.homeSuggest} ltv={data.ltv} today={data.today} reload={reload} />
          <section className="card">
            <h2>{t('Loan parts')}</h2>
            <div className="table-wrap">
              <table className="mortgage-parts">
                <thead>
                  <tr>
                    <th>{t('Part')}</th>
                    <th className="right">{t('Still to repay')}</th>
                    <th>{t('Interest')}</th>
                    <th className="right">{t('Each month')}</th>
                    <th>{t('Repaid')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {parts.map((p, i) => (
                    <tr key={p.id} id={`mortgage-${p.id}`} data-part={p.id}>
                      <td>
                        <i className="key-box" style={{ background: COLORS[i % COLORS.length] }} aria-hidden="true" />
                        <b>{p.name}</b> <span className="tag">{TYPE[p.type] ?? p.type}</span>
                        {p.example && <span className="tag">{t('example figures')}</span>}
                        {p.simulated && <span className="tag sim-tag">{t('simulated')}</span>}
                      </td>
                      <td className="right num" data-label={t('Still to repay')}>
                        {money0(p.balance)}
                        {p.savings && (
                          <div className="muted small">
                            {t('{amount} saved', { amount: money0(p.savings.balance) })}
                          </div>
                        )}
                      </td>
                      <td className="nowrap" data-label={t('Interest')}>
                        {pct(p.ratePct)}
                        <div className="muted small">
                          {p.fixedUntil > data.today
                            ? t('fixed until {date}', { date: day(p.fixedUntil) })
                            : t('fixed period ended')}
                        </div>
                      </td>
                      <td className="right num" data-label={t('Each month')}>
                        {money(p.payment)}
                        {p.view && (
                          <div className="muted small">
                            {t('{amount} interest', { amount: money0(p.view.interest) })}
                          </div>
                        )}
                      </td>
                      <td className="nowrap" data-label={t('Repaid')}>
                        {repaidText(p)}
                      </td>
                      <td className="right">
                        <a href={`#recurring/${p.id}`} title={t('The figures of this part, and change them')}>
                          {t('Details ›')}
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted small">
              {t(
                parts.some((p) => p.newRatePct === null)
                  ? "After a fixed period the part counts with an example rate of 3.8%, or the rate you expect then, filled in under Details. These are calculations with your figures, not advice: your lender's statement decides."
                  : "After a fixed period the part counts with the rate you expect then, filled in under Details. These are calculations with your figures, not advice: your lender's statement decides.",
              )}
            </p>
          </section>
          <RepayExtra parts={parts} />
          <BreakRate parts={parts} today={data.today} onChange={reload} />
          <section className="card">
            <h2>{t('How it comes down')}</h2>
            <p className="muted">
              {t(
                totals.savings
                  ? 'What is left of each part at the end of every year; a savings mortgage stays the same until its savings pay it off.'
                  : 'What is left of each part at the end of every year.',
              )}
            </p>
            <Afbouw years={data.years} parts={parts} />
          </section>
        </>
      )}
      {parts.length > 0 && (
        <details className="card add-more" data-add-more="mortgage">
          <summary>{t('Another loan part?')}</summary>
          <p className="muted small">{t('Each part with its own monthly payment is added on that payment.')}</p>
          <StartProduct kind="mortgage" />
        </details>
      )}
    </>
  );
}

function NoMortgage() {
  return (
    <section className="card" data-no-mortgage>
      <h2>{t('Add your mortgage')}</h2>
      <p>
        {rich(
          'Your bank shows the monthly payment to your lender, not the mortgage itself. Pick that payment, answer <b>Is this your mortgage?</b> and fill in the figures from your mortgage papers. Each loan part with its own payment is a part here, so add each one the same way.',
          { b: (text) => <b>{text}</b> },
        )}
      </p>
      <StartProduct kind="mortgage" />
      <p className="muted small">
        {rich(
          'Want to see how it works first? Under Preferences → Start again, the example family <i>Married, a baby, own house</i> has three loan parts.',
          { i: (text) => <i>{text}</i> },
        )}
      </p>
    </section>
  );
}

function repaidText(p: Part) {
  if (p.type === 'interest_only')
    return p.endDate ? (
      <>
        {t('at once, {date}', { date: monthYear(p.endDate) })}
        <div className="muted small">{t('{amount} due then', { amount: money0(p.balance) })}</div>
      </>
    ) : (
      <>
        {t('not repaid')}
        <div className="muted small">{t('until the home is sold')}</div>
      </>
    );
  if (p.type === 'savings')
    return p.repaidOn ? (
      <>
        {monthYear(p.repaidOn)}
        <div className="muted small">
          {p.leftAtEnd ? t('{amount} left after the savings', { amount: money0(p.leftAtEnd) }) : t('by the savings')}
        </div>
      </>
    ) : (
      '—'
    );
  return p.repaidOn ? (
    monthYear(p.repaidOn)
  ) : (
    <>
      {t('not repaid')}
      <div className="muted small">{t('the payment does not cover the interest')}</div>
    </>
  );
}

const monthYear = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' });
const yearsText = (n: number) => plural(n, '{n} year', '{n} years');
const monthsText = (n: number) => plural(n, '{n} month', '{n} months');
const yearsFrom = (a: string, b: string) => {
  const m = (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
  const y = Math.floor(m / 12),
    r = m % 12;
  return y
    ? r
      ? t('{years} and {months}', { years: yearsText(y), months: monthsText(r) })
      : yearsText(y)
    : monthsText(r);
};

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="card stat pic-tile">
      <span>{label}</span>
      <b>{value}</b>
      <small className="muted">{note}</small>
    </div>
  );
}

/** Stacked columns: what is left of each part, now and at the end of every year. */
function Afbouw({ years, parts }: { years: Year[]; parts: Part[] }) {
  const { ref, width } = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  // Stop at the first year end where everything is repaid.
  const end = years.findIndex((y, i) => i > 0 && y.total === 0);
  const rows = end > 0 ? years.slice(0, end + 1) : years;
  const n = rows.length,
    height = 240;
  const marks = ticks(0, Math.max(1, ...rows.map((r) => r.total)));
  const hi = Math.max(1, marks[marks.length - 1]);
  const compact = hi >= 1_000_000;
  const pad = { l: compact ? 46 : 54, r: 10, t: 10, b: 24 };
  const slot = (width - pad.l - pad.r) / Math.max(1, n);
  const X = (i: number) => pad.l + slot * (i + 0.5);
  const Y = (v: number) => pad.t + (1 - v / hi) * (height - pad.t - pad.b);
  const bar = Math.max(3, Math.min(26, slot - 3));
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((width - pad.l) / 44))));
  const at = (clientX: number, box: DOMRect) =>
    Math.max(0, Math.min(n - 1, Math.floor((clientX - box.left - pad.l) / slot)));
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setHover((h) => Math.max(0, Math.min(n - 1, (h ?? 0) + (e.key === 'ArrowRight' ? 1 : -1))));
    }
    if (e.key === 'Escape') setHover(null);
  };
  const column = (r: Year, i: number) => {
    const segs: React.ReactElement[] = [];
    let base = 0;
    const filled = parts.map((p, k) => ({ v: r.balances[p.id] ?? 0, k })).filter((s) => s.v > 0);
    filled.forEach((s, j) => {
      const y0 = Y(base),
        y1 = Y(base + s.v),
        top = j === filled.length - 1;
      // A 2px gap between segments; the top one gets the rounded data end.
      const h = Math.max(0, y0 - y1 - (j > 0 ? 2 : 0)),
        x = X(i) - bar / 2,
        yTop = y0 - (j > 0 ? 2 : 0) - h,
        rr = top ? Math.min(4, bar / 2, h) : 0;
      if (h >= 0.5)
        segs.push(
          <path
            key={s.k}
            d={`M${x},${yTop + h} V${yTop + rr} Q${x},${yTop} ${x + rr},${yTop} H${x + bar - rr} Q${x + bar},${yTop} ${x + bar},${yTop + rr} V${yTop + h} Z`}
            fill={COLORS[s.k % COLORS.length]}
            opacity={hover === null || hover === i ? 1 : 0.55}
          />,
        );
      base += s.v;
    });
    return <g key={i}>{segs}</g>;
  };
  const shown = hover ?? 0;
  return (
    <div className="pic-chart" data-afbouw>
      <div className="pic-legend">
        {parts.map((p, k) => (
          <span key={p.id}>
            <i className="key-box" style={{ background: COLORS[k % COLORS.length] }} />
            {p.name} <b>{money0(rows[shown].balances[p.id] ?? 0)}</b>
          </span>
        ))}
        <span className="muted">{yearOf(rows[shown].year)}</span>
      </div>
      <div ref={ref} className="pic-plot">
        <svg
          width={width}
          height={height}
          role="img"
          tabIndex={0}
          aria-label={t(
            'What is left of each loan part, now and at the end of every year. Use the arrow keys to read a year; the table below has every value.',
          )}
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
          {rows.map(column)}
          {rows.map(
            (r, i) =>
              (i % every === 0 || i === n - 1) &&
              (i === n - 1 || n - 1 - i >= every * 0.6) && (
                <text key={i} x={X(i)} y={height - 6} textAnchor="middle" className="pic-tick">
                  {r.year === null ? t('now') : `’${String(r.year).slice(2)}`}
                </text>
              ),
          )}
        </svg>
        {hover !== null && (
          <div className="pic-tip" style={{ left: Math.max(80, Math.min(width - 80, X(hover))) }} role="status">
            <span className="muted">{yearOf(rows[hover].year)}</span>
            {parts.map((p, k) => (
              <span key={p.id}>
                <i className="key-box" style={{ background: COLORS[k % COLORS.length] }} />
                <b>{money0(rows[hover].balances[p.id] ?? 0)}</b> {p.name}
              </span>
            ))}
            <span>
              {rows[hover].ltv !== null
                ? rich('<b>{amount}</b> together, {share} of the value', {
                    b: (text) => <b>{text}</b>,
                    amount: money0(rows[hover].total),
                    share: pct(rows[hover].ltv),
                  })
                : rich('<b>{amount}</b> together', { b: (text) => <b>{text}</b>, amount: money0(rows[hover].total) })}
            </span>
            {rows[hover].year !== null && (
              <span>{t('{amount} interest that year', { amount: money0(rows[hover].interest) })}</span>
            )}
          </div>
        )}
      </div>
      <div className="row between pic-foot">
        <span className="muted small">{t('After the fixed periods with the rate expected then.')}</span>
        <button className="link small" aria-expanded={table} onClick={() => setTable(!table)}>
          {table ? t('Hide the table') : t('Show as a table')}
        </button>
      </div>
      {table && (
        <div className="pic-table">
          <table data-afbouw-table>
            <thead>
              <tr>
                <th>{t('Year')}</th>
                {parts.map((p) => (
                  <th key={p.id} className="right">
                    {p.name}
                  </th>
                ))}
                <th className="right">{t('Together')}</th>
                {rows[0].ltv !== null && <th className="right">{t('Of the value')}</th>}
                <th className="right">{t('Interest')}</th>
                <th className="right">{t('Repaid')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td className="nowrap">{yearOf(r.year)}</td>
                  {parts.map((p) => (
                    <td key={p.id} className="right num">
                      {money0(r.balances[p.id] ?? 0)}
                    </td>
                  ))}
                  <td className="right num">
                    <b>{money0(r.total)}</b>
                  </td>
                  {r.ltv !== null && <td className="right num">{pct(r.ltv)}</td>}
                  <td className="right num">{r.year === null ? '' : money0(r.interest)}</td>
                  <td className="right num">{r.year === null ? '' : money0(r.repaid)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const VALUATION: Record<string, string> = {
  appraisal: t('appraisal'),
  woz: t('WOZ value'),
  own_estimate: t('own estimate'),
};
const LABELS = ['A++++', 'A+++', 'A++', 'A+', 'A', 'B', 'C', 'D', 'E', 'F', 'G'];
const monthOf = (ym: string) => monthYear(`${ym}-01`);

/** The home the mortgage is secured on, and the loan as a share of its value now and later. */
function HomeCard({
  home,
  suggest,
  ltv,
  today,
  reload,
}: {
  home: any;
  suggest: number | null;
  ltv: any;
  today: string;
  reload: () => void;
}) {
  const [editing, setEditing] = useState(false);
  if (editing || !home)
    return (
      <HomeForm
        home={home}
        suggest={suggest}
        today={today}
        onDone={() => {
          setEditing(false);
          reload();
        }}
        onCancel={home ? () => setEditing(false) : null}
      />
    );
  return (
    <section className="card home-card" data-home>
      <div className="card-head">
        <h2>{home.name}</h2>
        <span className="row home-actions">
          {home.example && <span className="tag">{t('example figures')}</span>}
          <button className="link small" onClick={() => setEditing(true)}>
            {t('Change')}
          </button>
        </span>
      </div>
      <p className="muted small home-sub">{t('What the mortgage is secured on.')}</p>
      <div className="home-grid">
        <dl className="home-facts">
          <dt>{t('Market value')}</dt>
          <dd>
            {money0(home.marketValue)}{' '}
            <span className="muted small">
              {VALUATION[home.valuation]}, {day(home.valuedOn)} {home.valuedOn.slice(0, 4)}
            </span>
          </dd>
          {home.wozValue && (
            <>
              <dt>{t('WOZ value')}</dt>
              <dd>
                {money0(home.wozValue)}
                {home.wozYear && <span className="muted small"> {t('for {year}', { year: home.wozYear })}</span>}
              </dd>
            </>
          )}
          <dt>{t('NHG')}</dt>
          <dd>{home.nhg ? t('Yes, with the national mortgage guarantee') : t('No')}</dd>
          {home.energyLabel && (
            <>
              <dt>{t('Energy label')}</dt>
              <dd>
                <span className={`energy-label e-${home.energyLabel.replace(/\+/g, 'p')}`}>{home.energyLabel}</span>
              </dd>
            </>
          )}
          {home.builtYear && (
            <>
              <dt>{t('Built')}</dt>
              <dd>{home.builtYear}</dd>
            </>
          )}
        </dl>
        {ltv && (
          <div className="home-ltv" data-ltv>
            <span className="muted small">{t('Loan to value')}</span>
            <b className="num">{pct(ltv.now)}</b>
            <div className="ltv-bar" aria-hidden="true">
              <i style={{ width: `${Math.min(100, ltv.now)}%` }} />
              {[60, 70, 80, 90].map((c) => (
                <u key={c} style={{ left: `${c}%` }} />
              ))}
            </div>
            {home.nhg ? (
              <p className="small">{t('With NHG the rate does not depend on this share: you have the NHG rate.')}</p>
            ) : (
              <>
                <p className="small">
                  {ltv.class
                    ? rich('In the risk class <b>up to {share}%</b> that most lenders use for the rate.', {
                        b: (text) => <b>{text}</b>,
                        share: ltv.class,
                      })
                    : t('More than the home is worth: most lenders charge their highest surcharge.')}
                </p>
                {ltv.steps.length > 0 && (
                  <ul className="ltv-steps small" data-ltv-steps>
                    {ltv.steps.map((s: any) => (
                      <li key={s.below}>
                        {s.below === 0 ? t('Repaid') : t('Up to {share}%', { share: s.below })}{' '}
                        <span className="muted">{t('from {month}', { month: monthOf(s.from) })}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="muted small">
                  {t(
                    "When you drop into a lower class, many lenders lower the rate on request, also during the fixed period: ask yours, with a recent valuation. Worked out with today's value and the whole loan.",
                  )}
                </p>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function HomeForm({
  home,
  suggest,
  today,
  onDone,
  onCancel,
}: {
  home: any;
  suggest: number | null;
  today: string;
  onDone: () => void;
  onCancel: (() => void) | null;
}) {
  const [name, setName] = useState(home?.name ?? t('Our home'));
  const [value, setValue] = useState(
    home ? String(Math.round(home.marketValue / 100)) : suggest ? String(Math.round(suggest / 100)) : '',
  );
  const [on, setOn] = useState(home?.valuedOn ?? today);
  const [how, setHow] = useState(home?.valuation ?? 'own_estimate');
  const [woz, setWoz] = useState(home?.wozValue ? String(Math.round(home.wozValue / 100)) : '');
  const [wozYear, setWozYear] = useState(home?.wozYear ? String(home.wozYear) : '');
  const [nhg, setNhg] = useState(!!home?.nhg);
  const [label, setLabel] = useState(home?.energyLabel ?? '');
  const [built, setBuilt] = useState(home?.builtYear ? String(home.builtYear) : '');
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const bad = (f: string) => (error?.field === f ? 'bad' : undefined);
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const body = {
      name: name.trim(),
      marketValue: euros(value),
      valuedOn: on,
      valuation: how,
      wozValue: woz.trim() ? euros(woz) : null,
      wozYear: wozYear.trim() ? Number(wozYear) : null,
      nhg,
      energyLabel: label || null,
      builtYear: built.trim() ? Number(built) : null,
    };
    api('/mortgage/home', { method: 'PUT', body })
      .then(onDone)
      .catch((err) => setError({ text: err.message, field: err.field }));
  };
  const forget = () => {
    if (confirm(t('Forget what you filled in about the home?')))
      api('/mortgage/home', { method: 'DELETE' })
        .then(onDone)
        .catch((err) => setError({ text: err.message }));
  };
  return (
    <form className="card mortgage-form" data-home-form onSubmit={save}>
      <h2>{home ? t('Change the home') : t('The home it is secured on')}</h2>
      <p className="muted">
        {home
          ? t('New valuation or WOZ letter? Fill it in, and the loan to value follows.')
          : t(
              'With its value the app shows your loan to value and when you drop into a lower risk class, which can lower your rate.',
            )}
        {!home && suggest ? ` ${t('The value comes from your mortgage figures; check it.')}` : ''}
      </p>
      <div className="mortgage-fields">
        <label>
          {t('Name')}
          <input className={bad('name')} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </label>
        <label>
          {t('Market value')}
          <input
            className={bad('marketValue')}
            inputMode="decimal"
            placeholder={money0(45000000)}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            required
          />
        </label>
        <label>
          {t('Valued on')}
          <input
            className={bad('valuedOn')}
            type="date"
            max={today}
            value={on}
            onChange={(e) => setOn(e.target.value)}
            required
          />
        </label>
        <label>
          {t('How')}
          <select className={bad('valuation')} value={how} onChange={(e) => setHow(e.target.value)}>
            <option value="appraisal">{t('Appraisal')}</option>
            <option value="woz">{t('WOZ value')}</option>
            <option value="own_estimate">{t('Own estimate')}</option>
          </select>
        </label>
        <label>
          {t('WOZ value')} <span className="muted small">{t('(optional)')}</span>
          <input
            className={bad('wozValue')}
            inputMode="decimal"
            placeholder={t("from the municipality's letter")}
            value={woz}
            onChange={(e) => setWoz(e.target.value)}
          />
        </label>
        <label>
          {t('WOZ for the year')} <span className="muted small">{t('(optional)')}</span>
          <input
            className={bad('wozYear')}
            inputMode="numeric"
            placeholder={today.slice(0, 4)}
            value={wozYear}
            onChange={(e) => setWozYear(e.target.value)}
          />
        </label>
        <label>
          {t('Energy label')} <span className="muted small">{t('(optional)')}</span>
          <select className={bad('energyLabel')} value={label} onChange={(e) => setLabel(e.target.value)}>
            <option value="">{t('Not known')}</option>
            {LABELS.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('Year built')} <span className="muted small">{t('(optional)')}</span>
          <input
            className={bad('builtYear')}
            inputMode="numeric"
            placeholder="1998"
            value={built}
            onChange={(e) => setBuilt(e.target.value)}
          />
        </label>
      </div>
      <label className="inline">
        <input type="checkbox" checked={nhg} onChange={(e) => setNhg(e.target.checked)} /> {t('With NHG')}{' '}
        <span className="muted small">{t('(the national mortgage guarantee)')}</span>
      </label>
      {error && (
        <p className="error" role="alert">
          {error.text}
        </p>
      )}
      <div className="row">
        <button className="primary" type="submit">
          {t('Save')}
        </button>
        {onCancel && (
          <button type="button" className="link" onClick={onCancel}>
            {t('Cancel')}
          </button>
        )}
        {home && (
          <button type="button" className="link danger" onClick={forget}>
            {t('Forget the home')}
          </button>
        )}
      </div>
    </form>
  );
}

/** Repay extra on a part: what is left without a fee this year, and what it does, then Pay filled in. */
function RepayExtra({ parts }: { parts: Part[] }) {
  const can = parts.filter((p) => p.type !== 'savings' && p.balance > 0);
  const best = [...can].sort((a, b) => b.ratePct - a.ratePct)[0];
  const [part, setPart] = useState(best?.id ?? '');
  const [amount, setAmount] = useState('5000');
  const [r, setR] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const cents = euros(amount);
    if (!part || !(cents > 0)) {
      setR(null);
      return;
    }
    const id = setTimeout(
      () =>
        api(`/mortgage/extra?part=${part}&amount=${cents}`)
          .then((x) => {
            setR(x);
            setError(null);
          })
          .catch((e) => {
            setR(null);
            setError(e.message);
          }),
      250,
    );
    return () => clearTimeout(id);
  }, [part, amount]);
  if (!best) return null;
  const savingsOnly = parts.some((p) => p.type === 'savings');
  const months = (n: number) =>
    n >= 12 ? `${yearsText(Math.floor(n / 12))}${n % 12 ? ` ${monthsText(n % 12)}` : ''}` : monthsText(n);
  return (
    <section className="card repay-extra" data-repay-extra>
      <h2>{t('Repay extra')}</h2>
      <p className="muted">
        {t(
          'Money left over? Repaying a part with a high rate saves the most interest. You pay it yourself, through Pay; your lender then takes it off.',
        )}
        {savingsOnly
          ? ` ${t("A savings mortgage is left out: extra money goes into its savings, by your lender's rules.")}`
          : ''}
      </p>
      <div className="row repay-inputs">
        <label>
          {t('Part')}
          <select value={part} onChange={(e) => setPart(e.target.value)} data-repay-part>
            {can.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {pct(p.ratePct)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('Amount')}
          <input
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder={money0(500000)}
            data-repay-amount
          />
        </label>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {r && (
        <div data-repay-result aria-live="polite">
          <p className={`small ${r.aboveFree ? 'warn-text' : ''}`} data-repay-free>
            {r.aboveFree
              ? rich(
                  'Without a fee you can repay <b>{free}</b> more this year: {above} of this is above that, and your lender may charge a fee on it. Repay the rest from 1 January, or ask your lender.',
                  { b: (text) => <b>{text}</b>, free: money0(r.freeLeft), above: money0(r.aboveFree) },
                )
              : t(
                  r.paidThisYear
                    ? 'Within what most lenders let you repay without a fee: {left} left this year (10% of the loan, minus {paid} you paid extra this year).'
                    : 'Within what most lenders let you repay without a fee: {left} left this year (10% of the loan).',
                  { left: money0(r.freeLeft), paid: money0(r.paidThisYear ?? 0) },
                )}
          </p>
          <div className={`repay-ways ${r.shorterTerm ? 'two' : ''}`}>
            <div data-repay-way="payment">
              <span className="muted small">
                {r.shorterTerm ? t('Your lender lowers the payment') : t('The payment falls')}
              </span>
              <b className="num">
                {rich('{amount} <small>a month</small>', {
                  amount: money(r.lowerPayment.payment),
                  small: (text) => <span className="small muted">{text}</span>,
                })}
              </b>
              <span className="small">
                {r.lowerPayment.interestSaved !== null
                  ? t('{down} less, the same end date; {saved} less interest in all', {
                      down: money(r.lowerPayment.paymentDown),
                      saved: money0(r.lowerPayment.interestSaved),
                    })
                  : t('{down} less, the same end date', { down: money(r.lowerPayment.paymentDown) })}
              </span>
            </div>
            {r.shorterTerm && (
              <div data-repay-way="term">
                <span className="muted small">{t('Or the same payment, done sooner')}</span>
                <b className="num">{r.shorterTerm.payoffDate ? monthYear(r.shorterTerm.payoffDate) : '—'}</b>
                <span className="small">
                  {r.shorterTerm.interestSaved !== null
                    ? t(
                        r.shorterTerm.monthsSooner
                          ? '{time} sooner; {saved} less interest in all'
                          : 'about as soon; {saved} less interest in all',
                        { time: months(r.shorterTerm.monthsSooner), saved: money0(r.shorterTerm.interestSaved) },
                      )
                    : r.shorterTerm.monthsSooner
                      ? t('{time} sooner', { time: months(r.shorterTerm.monthsSooner) })
                      : t('about as soon')}
                </span>
              </div>
            )}
          </div>
          <p className="muted small">
            {r.shorterTerm
              ? t('Your lender decides which of the two; ask for the one you want.')
              : t('An interest-only part is not repaid monthly, so only the interest falls.')}{' '}
            {t(
              'Mortgage interest is usually deductible, so you gain a little less than shown. Worked out with the rate after the fixed period as filled in under Details.',
            )}
          </p>
          <div className="row">
            {r.pay.iban ? (
              <a
                className="button primary"
                href={payLink({ iban: r.pay.iban, name: r.pay.name, amount: r.amount, desc: r.pay.desc })}
                data-repay-pay
              >
                {t('Repay {amount} extra', { amount: money0(r.amount) })}
              </a>
            ) : (
              <span className="small">
                {t("The bank data does not show your lender's account: pay {amount} to {name} from your bank app.", {
                  amount: money0(r.amount),
                  name: r.pay.name,
                })}
              </span>
            )}
          </div>
          <p className="muted small">
            {rich(
              'Paid? Under <a>Details</a>, <i>Show it as processed by your lender</i> shows the part as if they had, until you fill in their new balance.',
              { a: (text) => <a href={`#recurring/${r.part.id}`}>{text}</a>, i: (text) => <i>{text}</i> },
            )}
          </p>
        </div>
      )}
    </section>
  );
}

const PERIODS = [5, 10, 15, 20];
const rateIn = (x: string) => {
  const v = Number(x.trim().replace('%', '').replace(',', '.'));
  return x.trim() && Number.isFinite(v) ? v : null;
};

/** Break the fixed rate of a part: the penalty, a new rate paid at once or averaged, against keeping it. */
function BreakRate({ parts, today, onChange }: { parts: Part[]; today: string; onChange: () => void }) {
  const can = parts.filter((p) => p.type !== 'savings' && p.balance > 0 && p.fixedUntil > today);
  const best = [...can].sort((a, b) => b.ratePct - a.ratePct)[0];
  const [part, setPart] = useState(best?.id ?? '');
  const [years, setYears] = useState(10);
  const [compare, setCompare] = useState('');
  const [rate, setRate] = useState('');
  const [way, setWay] = useState<'pay' | 'average'>('pay');
  const [r, setR] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!part) return;
    const c = rateIn(compare),
      nr = rateIn(rate);
    const q = `part=${part}&years=${years}${c !== null ? `&compare=${c}` : ''}${nr !== null ? `&rate=${nr}` : ''}`;
    const id = setTimeout(
      () =>
        api(`/mortgage/break?${q}`)
          .then((x) => {
            setR(x);
            setError(null);
          })
          .catch((e) => {
            setR(null);
            setError(e.message);
          }),
      250,
    );
    return () => clearTimeout(id);
  }, [part, years, compare, rate, n]);
  if (!best) return null;
  const record = () => {
    const chosen = way === 'average' && r.average ? r.average : r.pay;
    if (
      !confirm(
        t(
          'Record {rate} fixed for {years} years, {payment} a month from your payment on {date}? Do this once your lender has confirmed the new contract.',
          { rate: pct(chosen.ratePct), years, payment: money(chosen.payment), date: day(r.fixed.from) },
        ),
      )
    )
      return;
    api('/mortgage/break', {
      method: 'POST',
      body: {
        part,
        years,
        ratePct: chosen.ratePct,
        way: way === 'average' && r.average ? 'average' : 'pay',
        penalty: r.penalty,
      },
    })
      .then(() => {
        setCompare('');
        setRate('');
        setN((x) => x + 1);
        onChange();
      })
      .catch((e) => setError(e.message));
  };
  const undo = () =>
    api(`/mortgage/break?part=${part}`, { method: 'DELETE' })
      .then(() => {
        setN((x) => x + 1);
        onChange();
      })
      .catch((e) => setError(e.message));
  const diff = (saved: number) =>
    saved >= 0 ? (
      <span className="good-text">{t('{amount} less than keeping it', { amount: money0(saved) })}</span>
    ) : (
      <span>{t('{amount} more than keeping it', { amount: money0(-saved) })}</span>
    );
  const ways = r
    ? [
        {
          key: 'keep',
          title: t('Keep your contract'),
          rate: r.keep.ratePct,
          payment: r.keep.payment,
          cost: r.keep.interest,
          line: <>{t('{amount} interest', { amount: money0(r.keep.interest) })}</>,
        },
        {
          key: 'pay',
          title: t('Pay the penalty, new rate'),
          rate: r.pay.ratePct,
          payment: r.pay.payment,
          cost: r.pay.cost,
          line: (
            <>
              {r.penalty
                ? t('{interest} interest + {penalty} penalty', {
                    interest: money0(r.pay.interest),
                    penalty: money0(r.penalty),
                  })
                : t('{amount} interest', { amount: money0(r.pay.interest) })}
              <br />
              {diff(r.pay.saved)}
              {r.penalty ? (
                <>
                  <br />
                  {r.pay.breakEven
                    ? t('paid back by {month}', { month: monthYear(r.pay.breakEven) })
                    : t('not paid back in this period')}
                </>
              ) : null}
            </>
          ),
        },
        ...(r.average
          ? [
              {
                key: 'average',
                title: t('Rate averaging'),
                rate: r.average.ratePct,
                payment: r.average.payment,
                cost: r.average.cost,
                line: (
                  <>
                    {t('{rate} + {surcharge} for the penalty; {interest} interest', {
                      rate: pct(r.newContract.ratePct),
                      surcharge: pct(r.average.surchargePct),
                      interest: money0(r.average.interest),
                    })}
                    <br />
                    {diff(r.average.saved)}
                  </>
                ),
              },
            ]
          : []),
      ]
    : [];
  const cheapest = ways.length ? ways.reduce((a, b) => (b.cost < a.cost ? b : a)) : null;
  const c = r?.part.contract;
  return (
    <section className="card break-rate" data-break>
      <h2>{t('Break the fixed rate')}</h2>
      <p className="muted">
        {t(
          "Are today's rates lower than yours? A new contract before your fixed period ends can pay off, even with the penalty interest your lender asks. Your lender works out the real penalty; ask for their figures.",
        )}
      </p>
      <div className="row repay-inputs">
        <label>
          {t('Part')}
          <select
            value={part}
            onChange={(e) => {
              setPart(e.target.value);
              setCompare('');
              setRate('');
            }}
            data-break-part
          >
            {can.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {pct(p.ratePct)}
              </option>
            ))}
          </select>
        </label>
        <div>
          <span className="field-label">{t('New fixed period')}</span>
          <div className="seg" role="group" aria-label={t('New fixed period')}>
            {PERIODS.map((y) => (
              <button
                key={y}
                type="button"
                className={y === years ? 'on' : ''}
                aria-pressed={y === years}
                onClick={() => setYears(y)}
              >
                {yearsText(y)}
              </button>
            ))}
          </div>
        </div>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {r && (
        <div data-break-result aria-live="polite">
          {c && (
            <p className="small notice" data-break-recorded>
              {t(
                !c.penalty
                  ? "Recorded on {on}: {rate} fixed until {until}, {payment} a month from your payment on {from}. Until your lender's figures are filled in under Details, the app counts with this payment."
                  : c.way === 'average'
                    ? "Recorded on {on}: {rate} fixed until {until}, {payment} a month from your payment on {from}, {penalty} penalty averaged into the rate. Until your lender's figures are filled in under Details, the app counts with this payment."
                    : "Recorded on {on}: {rate} fixed until {until}, {payment} a month from your payment on {from}, {penalty} penalty paid at once. Until your lender's figures are filled in under Details, the app counts with this payment.",
                {
                  on: day(c.on),
                  rate: pct(r.part.ratePct),
                  until: monthYear(r.part.fixedUntil),
                  payment: money(c.payment),
                  from: day(c.from),
                  penalty: money0(c.penalty ?? 0),
                },
              )}{' '}
              <button type="button" className="link" onClick={undo}>
                {t('Undo')}
              </button>
            </p>
          )}
          <p className="small">
            {rich(
              r.fixed.months === 1
                ? 'Your rate is <b>{rate}</b>, fixed until {until}: {n} payment to go.'
                : 'Your rate is <b>{rate}</b>, fixed until {until}: {n} payments to go.',
              {
                b: (text) => <b>{text}</b>,
                rate: pct(r.keep.ratePct),
                until: monthYear(r.fixed.until),
                n: r.fixed.months,
              },
            )}
          </p>
          <div className="row repay-inputs">
            <label>
              {plural(
                r.compare.years,
                'Rate today for the rest of your fixed period ({n} year)',
                'Rate today for the rest of your fixed period ({n} years)',
              )}
              <input
                inputMode="decimal"
                value={compare}
                onChange={(e) => setCompare(e.target.value)}
                placeholder={pct(r.rates.compare)}
                data-break-compare
              />
            </label>
            <label>
              {t('New rate for {n} years', { n: years })}
              <input
                inputMode="decimal"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
                placeholder={pct(r.rates.periods.find((p: any) => p.years === years)?.ratePct ?? r.newContract.ratePct)}
                data-break-rate
              />
            </label>
          </div>
          <p className="muted small">
            {r.yours.compare && r.yours.rate ? (
              t('With the rates you filled in.')
            ) : (
              <>
                {t(
                  r.rates.nhg
                    ? r.rates.classKnown
                      ? 'Empty fields use example rates of a fictional lender ({asOf}) for a loan with NHG.'
                      : 'Empty fields use example rates of a fictional lender ({asOf}) for a loan with NHG: fill in your home above for the rate of your class.'
                    : r.rates.class
                      ? r.rates.classKnown
                        ? 'Empty fields use example rates of a fictional lender ({asOf}) for a loan up to {share}% of the home value.'
                        : 'Empty fields use example rates of a fictional lender ({asOf}) for a loan up to {share}% of the home value: fill in your home above for the rate of your class.'
                      : r.rates.classKnown
                        ? 'Empty fields use example rates of a fictional lender ({asOf}) for a loan over 100% of the home value.'
                        : 'Empty fields use example rates of a fictional lender ({asOf}) for a loan over 100% of the home value: fill in your home above for the rate of your class.',
                  { asOf: monthYear(r.rates.asOf), share: r.rates.class ?? 100 },
                )}{' '}
                {t("Fill in your lender's rates instead.")}
              </>
            )}
          </p>
          <div className={`break-penalty ${r.penalty ? 'notice' : ''}`} data-break-penalty>
            {r.penalty ? (
              <>
                <b>{t('Penalty interest about {amount}', { amount: money0(r.penalty) })}</b>
                <p className="small">
                  {t(
                    "Your rate minus today's ({yours} − {today}) on {base}: the loan minus the {free} you may still repay without a fee this year. Each month of the {months} to go, discounted to today. Paid at once, it is usually deductible in your tax return for that year.",
                    {
                      yours: pct(r.keep.ratePct),
                      today: pct(r.compare.ratePct),
                      base: money0(r.part.balance - r.free),
                      free: money0(r.free),
                      months: r.fixed.months,
                    },
                  )}
                </p>
              </>
            ) : (
              <>
                <b>{t('No penalty')}</b>
                <p className="small">
                  {t(
                    "Your rate is not above today's {rate} for the rest of your fixed period. A new contract only helps when its rate is lower than yours.",
                    { rate: pct(r.compare.ratePct) },
                  )}
                </p>
              </>
            )}
          </div>
          <div className={`repay-ways three`} data-break-ways>
            {ways.map((w) => (
              <div
                key={w.key}
                data-break-way={w.key}
                className={cheapest?.key === w.key && ways.length > 1 ? 'best' : ''}
              >
                <span className="muted small">
                  {cheapest?.key === w.key && ways.length > 1 ? t('{title} · cheapest', { title: w.title }) : w.title}
                </span>
                <b className="num">{pct(w.rate)}</b>
                <span className="small">
                  {t('{amount} a month', { amount: money(w.payment) })}
                  {w.key !== 'keep' && w.payment !== r.keep.payment
                    ? ` (${w.payment < r.keep.payment ? '−' : '+'}${money(Math.abs(w.payment - r.keep.payment))})`
                    : ''}
                </span>
                <span className="small">{w.line}</span>
              </div>
            ))}
          </div>
          <p className="muted small">
            {t(
              "Compared over {months} months, until {until}: the interest you pay and the penalty, with today's new rate after a fixed period ends. Not counted: what the penalty would have earned in your savings, and your lender's or adviser's costs. Calculations, not advice: your lender's offer decides.",
              { months: r.window.months, until: monthYear(r.window.until) },
            )}
          </p>
          <div className="row break-record">
            {r.average && (
              <div className="seg" role="group" aria-label={t('How to pay the penalty')}>
                <button
                  type="button"
                  className={way === 'pay' ? 'on' : ''}
                  aria-pressed={way === 'pay'}
                  onClick={() => setWay('pay')}
                >
                  {t('Pay at once')}
                </button>
                <button
                  type="button"
                  className={way === 'average' ? 'on' : ''}
                  aria-pressed={way === 'average'}
                  onClick={() => setWay('average')}
                >
                  {t('Averaging')}
                </button>
              </div>
            )}
            <button type="button" onClick={record} data-break-record>
              {t('Record the new contract')}
            </button>
          </div>
          <p className="muted small">
            {t(
              'Agreed with your lender? Record it: from your next payment the app counts with the new payment, in the outlook too.',
            )}
          </p>
        </div>
      )}
    </section>
  );
}
