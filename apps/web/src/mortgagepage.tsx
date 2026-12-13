import { useEffect, useState } from 'react';
import { api, day, money, money0 } from './api';
import { euros } from './mortgage';
import { payLink } from './paylink';
import { axisMoney, ticks, useWidth } from './charts';
import { useData } from './usedata';
import { Loading } from './pages';

const TYPE: Record<string, string> = {
  annuity: 'annuity',
  linear: 'linear',
  interest_only: 'interest only',
  savings: 'savings mortgage',
};
/** The series colours in a fixed order: the first part always gets the first colour. */
const COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)'];
const pct = (p: number) => `${p.toLocaleString('en-GB', { maximumFractionDigits: 2 })}%`;
const yearOf = (y: number | null) => (y === null ? 'Now' : `End of ${y}`);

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
    t = data.totals;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Your mortgage</h1>
          <p className="muted">
            Every loan part, what is still to repay and how it comes down, worked out from your payments and the figures
            you filled in.
          </p>
        </div>
      </div>
      {!parts.length ? (
        <NoMortgage candidates={data.candidates} />
      ) : (
        <>
          <div className="stats" data-mortgage-totals>
            <Tile
              label="Still to repay"
              value={money0(t.balance)}
              note={
                t.savings
                  ? `${money0(t.savings)} saved towards it: ${money0(t.net)} net`
                  : `${parts.length === 1 ? 'one part' : `${parts.length} parts`}`
              }
            />
            <Tile
              label="Each month"
              value={money0(t.payment)}
              note={`${money0(t.interest)} interest · ${money0(t.repayment)} ${t.savings ? 'repaid or saved' : 'repaid'}`}
            />
            <Tile
              label="Mortgage-free"
              value={t.freeOn ? monthYear(t.freeOn) : '—'}
              note={t.freeOn ? `in ${yearsFrom(data.today, t.freeOn)}` : 'a part is not repaid by its payments'}
            />
            <Tile
              label="Interest, next 12 months"
              value={money0(parts.reduce((x, p) => x + p.interestYear, 0))}
              note="before any tax relief"
            />
          </div>
          <HomeCard home={data.home} suggest={data.homeSuggest} ltv={data.ltv} today={data.today} reload={reload} />
          <section className="card">
            <h2>Loan parts</h2>
            <div className="table-wrap">
              <table className="mortgage-parts">
                <thead>
                  <tr>
                    <th>Part</th>
                    <th className="right">Still to repay</th>
                    <th>Interest</th>
                    <th className="right">Each month</th>
                    <th>Repaid</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {parts.map((p, i) => (
                    <tr key={p.id} data-part={p.id}>
                      <td>
                        <i className="key-box" style={{ background: COLORS[i % COLORS.length] }} aria-hidden="true" />
                        <b>{p.name}</b> <span className="tag">{TYPE[p.type] ?? p.type}</span>
                        {p.example && <span className="tag">example figures</span>}
                        {p.simulated && <span className="tag sim-tag">simulated</span>}
                      </td>
                      <td className="right num" data-label="Still to repay">
                        {money0(p.balance)}
                        {p.savings && <div className="muted small">{money0(p.savings.balance)} saved</div>}
                      </td>
                      <td className="nowrap" data-label="Interest">
                        {pct(p.ratePct)}
                        <div className="muted small">
                          {p.fixedUntil > data.today ? `fixed until ${day(p.fixedUntil)}` : 'fixed period ended'}
                        </div>
                      </td>
                      <td className="right num" data-label="Each month">
                        {money(p.payment)}
                        {p.view && <div className="muted small">{money0(p.view.interest)} interest</div>}
                      </td>
                      <td className="nowrap" data-label="Repaid">
                        {repaidText(p)}
                      </td>
                      <td className="right">
                        <a href={`#recurring/${p.id}`} title="The figures of this part, and change them">
                          Details ›
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted small">
              After a fixed period the part counts with{' '}
              {parts.some((p) => p.newRatePct === null) ? 'an example rate of 3.8%, or ' : ''}the rate you expect then,
              filled in under Details. These are calculations with your figures, not advice: your lender's statement
              decides.
            </p>
          </section>
          <RepayExtra parts={parts} />
          <BreakRate parts={parts} today={data.today} onChange={reload} />
          <section className="card">
            <h2>How it comes down</h2>
            <p className="muted">
              What is left of each part at the end of every year
              {t.savings ? '; a savings mortgage stays the same until its savings pay it off' : ''}.
            </p>
            <Afbouw years={data.years} parts={parts} />
          </section>
        </>
      )}
    </>
  );
}

function NoMortgage({ candidates }: { candidates: { id: string; name: string; amount: number }[] }) {
  return (
    <section className="card" data-no-mortgage>
      <h2>No mortgage filled in yet</h2>
      <p>
        Your bank shows the monthly payment to your lender, not the mortgage itself. Open that payment under{' '}
        <a href="#recurring">Recurring</a> and answer <b>Is this your mortgage?</b> with its figures. Each loan part
        with its own payment is a part here.
      </p>
      {candidates.length > 0 && (
        <>
          <p>These payments look like a mortgage:</p>
          <ul className="plain-list">
            {candidates.map((c) => (
              <li key={c.id}>
                <a href={`#recurring/${c.id}`}>{c.name}</a> <span className="muted">{money(c.amount)} a month</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="muted small">
        Want to see how it works first? Under Preferences → Start again, the example family{' '}
        <i>Married, a baby, own house</i> has three loan parts.
      </p>
    </section>
  );
}

function repaidText(p: Part) {
  if (p.type === 'interest_only')
    return p.endDate ? (
      <>
        at once, {monthYear(p.endDate)}
        <div className="muted small">{money0(p.balance)} due then</div>
      </>
    ) : (
      <>
        not repaid<div className="muted small">until the home is sold</div>
      </>
    );
  if (p.type === 'savings')
    return p.repaidOn ? (
      <>
        {monthYear(p.repaidOn)}
        <div className="muted small">
          {p.leftAtEnd ? `${money0(p.leftAtEnd)} left after the savings` : 'by the savings'}
        </div>
      </>
    ) : (
      '—'
    );
  return p.repaidOn ? (
    monthYear(p.repaidOn)
  ) : (
    <>
      not repaid<div className="muted small">the payment does not cover the interest</div>
    </>
  );
}

const monthYear = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const yearsFrom = (a: string, b: string) => {
  const m = (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
  const y = Math.floor(m / 12),
    r = m % 12;
  return y
    ? `${y} year${y === 1 ? '' : 's'}${r ? ` and ${r} month${r === 1 ? '' : 's'}` : ''}`
    : `${r} month${r === 1 ? '' : 's'}`;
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
          aria-label="What is left of each loan part, now and at the end of every year. Use the arrow keys to read a year; the table below has every value."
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
                  {r.year === null ? 'now' : `’${String(r.year).slice(2)}`}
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
              <b>{money0(rows[hover].total)}</b> together
              {rows[hover].ltv !== null ? `, ${pct(rows[hover].ltv!)} of the value` : ''}
            </span>
            {rows[hover].year !== null && <span>{money0(rows[hover].interest)} interest that year</span>}
          </div>
        )}
      </div>
      <div className="row between pic-foot">
        <span className="muted small">After the fixed periods with the rate expected then.</span>
        <button className="link small" aria-expanded={table} onClick={() => setTable(!table)}>
          {table ? 'Hide the table' : 'Show as a table'}
        </button>
      </div>
      {table && (
        <div className="pic-table">
          <table data-afbouw-table>
            <thead>
              <tr>
                <th>Year</th>
                {parts.map((p) => (
                  <th key={p.id} className="right">
                    {p.name}
                  </th>
                ))}
                <th className="right">Together</th>
                {rows[0].ltv !== null && <th className="right">Of the value</th>}
                <th className="right">Interest</th>
                <th className="right">Repaid</th>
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

const VALUATION: Record<string, string> = { appraisal: 'appraisal', woz: 'WOZ value', own_estimate: 'own estimate' };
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
          {home.example && <span className="tag">example figures</span>}
          <button className="link small" onClick={() => setEditing(true)}>
            Change
          </button>
        </span>
      </div>
      <p className="muted small home-sub">What the mortgage is secured on.</p>
      <div className="home-grid">
        <dl className="home-facts">
          <dt>Market value</dt>
          <dd>
            {money0(home.marketValue)}{' '}
            <span className="muted small">
              {VALUATION[home.valuation]}, {day(home.valuedOn)} {home.valuedOn.slice(0, 4)}
            </span>
          </dd>
          {home.wozValue && (
            <>
              <dt>WOZ value</dt>
              <dd>
                {money0(home.wozValue)}
                {home.wozYear && <span className="muted small"> for {home.wozYear}</span>}
              </dd>
            </>
          )}
          <dt>NHG</dt>
          <dd>{home.nhg ? 'Yes, with the national mortgage guarantee' : 'No'}</dd>
          {home.energyLabel && (
            <>
              <dt>Energy label</dt>
              <dd>
                <span className={`energy-label e-${home.energyLabel.replace(/\+/g, 'p')}`}>{home.energyLabel}</span>
              </dd>
            </>
          )}
          {home.builtYear && (
            <>
              <dt>Built</dt>
              <dd>{home.builtYear}</dd>
            </>
          )}
        </dl>
        {ltv && (
          <div className="home-ltv" data-ltv>
            <span className="muted small">Loan to value</span>
            <b className="num">{pct(ltv.now)}</b>
            <div className="ltv-bar" aria-hidden="true">
              <i style={{ width: `${Math.min(100, ltv.now)}%` }} />
              {[60, 70, 80, 90].map((c) => (
                <u key={c} style={{ left: `${c}%` }} />
              ))}
            </div>
            {home.nhg ? (
              <p className="small">With NHG the rate does not depend on this share: you have the NHG rate.</p>
            ) : (
              <>
                <p className="small">
                  {ltv.class ? (
                    <>
                      In the risk class <b>up to {ltv.class}%</b> that most lenders use for the rate.
                    </>
                  ) : (
                    <>More than the home is worth: most lenders charge their highest surcharge.</>
                  )}
                </p>
                {ltv.steps.length > 0 && (
                  <ul className="ltv-steps small" data-ltv-steps>
                    {ltv.steps.map((s: any) => (
                      <li key={s.below}>
                        {s.below === 0 ? 'Repaid' : `Up to ${s.below}%`}{' '}
                        <span className="muted">from {monthOf(s.from)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="muted small">
                  When you drop into a lower class, many lenders lower the rate on request, also during the fixed
                  period: ask yours, with a recent valuation. Worked out with today's value and the whole loan.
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
  const [name, setName] = useState(home?.name ?? 'Our home');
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
    if (confirm('Forget what you filled in about the home?'))
      api('/mortgage/home', { method: 'DELETE' })
        .then(onDone)
        .catch((err) => setError({ text: err.message }));
  };
  return (
    <form className="card mortgage-form" data-home-form onSubmit={save}>
      <h2>{home ? 'Change the home' : 'The home it is secured on'}</h2>
      <p className="muted">
        {home
          ? 'New valuation or WOZ letter? Fill it in, and the loan to value follows.'
          : 'With its value the app shows your loan to value and when you drop into a lower risk class, which can lower your rate.'}
        {!home && suggest ? ' The value comes from your mortgage figures; check it.' : ''}
      </p>
      <div className="mortgage-fields">
        <label>
          Name
          <input className={bad('name')} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </label>
        <label>
          Market value
          <input
            className={bad('marketValue')}
            inputMode="decimal"
            placeholder="€ 450,000"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            required
          />
        </label>
        <label>
          Valued on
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
          How
          <select className={bad('valuation')} value={how} onChange={(e) => setHow(e.target.value)}>
            <option value="appraisal">Appraisal</option>
            <option value="woz">WOZ value</option>
            <option value="own_estimate">Own estimate</option>
          </select>
        </label>
        <label>
          WOZ value <span className="muted small">(optional)</span>
          <input
            className={bad('wozValue')}
            inputMode="decimal"
            placeholder="from the municipality's letter"
            value={woz}
            onChange={(e) => setWoz(e.target.value)}
          />
        </label>
        <label>
          WOZ for the year <span className="muted small">(optional)</span>
          <input
            className={bad('wozYear')}
            inputMode="numeric"
            placeholder={today.slice(0, 4)}
            value={wozYear}
            onChange={(e) => setWozYear(e.target.value)}
          />
        </label>
        <label>
          Energy label <span className="muted small">(optional)</span>
          <select className={bad('energyLabel')} value={label} onChange={(e) => setLabel(e.target.value)}>
            <option value="">Not known</option>
            {LABELS.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          Year built <span className="muted small">(optional)</span>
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
        <input type="checkbox" checked={nhg} onChange={(e) => setNhg(e.target.checked)} /> With NHG{' '}
        <span className="muted small">(the national mortgage guarantee)</span>
      </label>
      {error && (
        <p className="error" role="alert">
          {error.text}
        </p>
      )}
      <div className="row">
        <button className="primary" type="submit">
          Save
        </button>
        {onCancel && (
          <button type="button" className="link" onClick={onCancel}>
            Cancel
          </button>
        )}
        {home && (
          <button type="button" className="link danger" onClick={forget}>
            Forget the home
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
    n >= 12
      ? `${Math.floor(n / 12)} year${n >= 24 ? 's' : ''}${n % 12 ? ` ${n % 12} month${n % 12 === 1 ? '' : 's'}` : ''}`
      : `${n} month${n === 1 ? '' : 's'}`;
  return (
    <section className="card repay-extra" data-repay-extra>
      <h2>Repay extra</h2>
      <p className="muted">
        Money left over? Repaying a part with a high rate saves the most interest. You pay it yourself, through Pay;
        your lender then takes it off.
        {savingsOnly
          ? " A savings mortgage is left out: extra money goes into its savings, by your lender's rules."
          : ''}
      </p>
      <div className="row repay-inputs">
        <label>
          Part
          <select value={part} onChange={(e) => setPart(e.target.value)} data-repay-part>
            {can.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {pct(p.ratePct)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Amount
          <input
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="€ 5,000"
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
            {r.aboveFree ? (
              <>
                Without a fee you can repay <b>{money0(r.freeLeft)}</b> more this year: {money0(r.aboveFree)} of this is
                above that, and your lender may charge a fee on it. Repay the rest from 1 January, or ask your lender.
              </>
            ) : (
              <>
                Within what most lenders let you repay without a fee: {money0(r.freeLeft)} left this year (10% of the
                loan{r.paidThisYear ? `, minus ${money0(r.paidThisYear)} you paid extra this year` : ''}).
              </>
            )}
          </p>
          <div className={`repay-ways ${r.shorterTerm ? 'two' : ''}`}>
            <div data-repay-way="payment">
              <span className="muted small">
                {r.shorterTerm ? 'Your lender lowers the payment' : 'The payment falls'}
              </span>
              <b className="num">
                {money(r.lowerPayment.payment)} <span className="small muted">a month</span>
              </b>
              <span className="small">
                {money(r.lowerPayment.paymentDown)} less, the same end date
                {r.lowerPayment.interestSaved !== null
                  ? `; ${money0(r.lowerPayment.interestSaved)} less interest in all`
                  : ''}
              </span>
            </div>
            {r.shorterTerm && (
              <div data-repay-way="term">
                <span className="muted small">Or the same payment, done sooner</span>
                <b className="num">{r.shorterTerm.payoffDate ? monthYear(r.shorterTerm.payoffDate) : '—'}</b>
                <span className="small">
                  {r.shorterTerm.monthsSooner ? `${months(r.shorterTerm.monthsSooner)} sooner` : 'about as soon'}
                  {r.shorterTerm.interestSaved !== null
                    ? `; ${money0(r.shorterTerm.interestSaved)} less interest in all`
                    : ''}
                </span>
              </div>
            )}
          </div>
          <p className="muted small">
            {r.shorterTerm
              ? 'Your lender decides which of the two; ask for the one you want. '
              : 'An interest-only part is not repaid monthly, so only the interest falls. '}
            Mortgage interest is usually deductible, so you gain a little less than shown. Worked out with the rate
            after the fixed period as filled in under Details.
          </p>
          <div className="row">
            {r.pay.iban ? (
              <a
                className="button primary"
                href={payLink({ iban: r.pay.iban, name: r.pay.name, amount: r.amount, desc: r.pay.desc })}
                data-repay-pay
              >
                Repay {money0(r.amount)} extra
              </a>
            ) : (
              <span className="small">
                The bank data does not show your lender's account: pay {money0(r.amount)} to {r.pay.name} from your bank
                app.
              </span>
            )}
          </div>
          <p className="muted small">
            Paid? Under <a href={`#recurring/${r.part.id}`}>Details</a>, <i>Show it as processed by your lender</i>{' '}
            shows the part as if they had, until you fill in their new balance.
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
        `Record ${pct(chosen.ratePct)} fixed for ${years} years, ${money(chosen.payment)} a month from your payment on ${day(r.fixed.from)}? Do this once your lender has confirmed the new contract.`,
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
      <span className="good-text">{money0(saved)} less than keeping it</span>
    ) : (
      <span>{money0(-saved)} more than keeping it</span>
    );
  const ways = r
    ? [
        {
          key: 'keep',
          title: 'Keep your contract',
          rate: r.keep.ratePct,
          payment: r.keep.payment,
          cost: r.keep.interest,
          line: <>{money0(r.keep.interest)} interest</>,
        },
        {
          key: 'pay',
          title: 'Pay the penalty, new rate',
          rate: r.pay.ratePct,
          payment: r.pay.payment,
          cost: r.pay.cost,
          line: (
            <>
              {money0(r.pay.interest)} interest{r.penalty ? <> + {money0(r.penalty)} penalty</> : null}
              <br />
              {diff(r.pay.saved)}
              {r.penalty ? (
                <>
                  <br />
                  {r.pay.breakEven ? `paid back by ${monthYear(r.pay.breakEven)}` : 'not paid back in this period'}
                </>
              ) : null}
            </>
          ),
        },
        ...(r.average
          ? [
              {
                key: 'average',
                title: 'Rate averaging',
                rate: r.average.ratePct,
                payment: r.average.payment,
                cost: r.average.cost,
                line: (
                  <>
                    {pct(r.newContract.ratePct)} + {pct(r.average.surchargePct)} for the penalty;{' '}
                    {money0(r.average.interest)} interest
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
      <h2>Break the fixed rate</h2>
      <p className="muted">
        Are today's rates lower than yours? A new contract before your fixed period ends can pay off, even with the
        penalty interest your lender asks. Your lender works out the real penalty; ask for their figures.
      </p>
      <div className="row repay-inputs">
        <label>
          Part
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
          <span className="field-label">New fixed period</span>
          <div className="seg" role="group" aria-label="New fixed period">
            {PERIODS.map((y) => (
              <button
                key={y}
                type="button"
                className={y === years ? 'on' : ''}
                aria-pressed={y === years}
                onClick={() => setYears(y)}
              >
                {y} years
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
              Recorded on {day(c.on)}: {pct(r.part.ratePct)} fixed until {monthYear(r.part.fixedUntil)},{' '}
              {money(c.payment)} a month from your payment on {day(c.from)}
              {c.penalty
                ? `, ${money0(c.penalty)} penalty ${c.way === 'average' ? 'averaged into the rate' : 'paid at once'}`
                : ''}
              . Until your lender's figures are filled in under Details, the app counts with this payment.{' '}
              <button type="button" className="link" onClick={undo}>
                Undo
              </button>
            </p>
          )}
          <p className="small">
            Your rate is <b>{pct(r.keep.ratePct)}</b>, fixed until {monthYear(r.fixed.until)}: {r.fixed.months} payment
            {r.fixed.months === 1 ? '' : 's'} to go.
          </p>
          <div className="row repay-inputs">
            <label>
              Rate today for the rest of your fixed period ({r.compare.years} year{r.compare.years === 1 ? '' : 's'})
              <input
                inputMode="decimal"
                value={compare}
                onChange={(e) => setCompare(e.target.value)}
                placeholder={pct(r.rates.compare)}
                data-break-compare
              />
            </label>
            <label>
              New rate for {years} years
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
              'With the rates you filled in.'
            ) : (
              <>
                Empty fields use example rates of a fictional lender ({monthYear(r.rates.asOf)}) for{' '}
                {r.rates.nhg ? 'a loan with NHG' : `a loan up to ${r.rates.class ?? 'over 100'}% of the home value`}
                {r.rates.classKnown ? '' : ': fill in your home above for the rate of your class'}. Fill in your
                lender's rates instead.
              </>
            )}
          </p>
          <div className={`break-penalty ${r.penalty ? 'notice' : ''}`} data-break-penalty>
            {r.penalty ? (
              <>
                <b>Penalty interest about {money0(r.penalty)}</b>
                <p className="small">
                  Your rate minus today's ({pct(r.keep.ratePct)} − {pct(r.compare.ratePct)}) on{' '}
                  {money0(r.part.balance - r.free)}: the loan minus the {money0(r.free)} you may still repay without a
                  fee this year. Each month of the {r.fixed.months} to go, discounted to today. Paid at once, it is
                  usually deductible in your tax return for that year.
                </p>
              </>
            ) : (
              <>
                <b>No penalty</b>
                <p className="small">
                  Your rate is not above today's {pct(r.compare.ratePct)} for the rest of your fixed period. A new
                  contract only helps when its rate is lower than yours.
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
                  {w.title}
                  {cheapest?.key === w.key && ways.length > 1 ? ' · cheapest' : ''}
                </span>
                <b className="num">{pct(w.rate)}</b>
                <span className="small">
                  {money(w.payment)} a month
                  {w.key !== 'keep' && w.payment !== r.keep.payment
                    ? ` (${w.payment < r.keep.payment ? '−' : '+'}${money(Math.abs(w.payment - r.keep.payment))})`
                    : ''}
                </span>
                <span className="small">{w.line}</span>
              </div>
            ))}
          </div>
          <p className="muted small">
            Compared over {r.window.months} months, until {monthYear(r.window.until)}: the interest you pay and the
            penalty, with today's new rate after a fixed period ends. Not counted: what the penalty would have earned in
            your savings, and your lender's or adviser's costs. Calculations, not advice: your lender's offer decides.
          </p>
          <div className="row break-record">
            {r.average && (
              <div className="seg" role="group" aria-label="How to pay the penalty">
                <button
                  type="button"
                  className={way === 'pay' ? 'on' : ''}
                  aria-pressed={way === 'pay'}
                  onClick={() => setWay('pay')}
                >
                  Pay at once
                </button>
                <button
                  type="button"
                  className={way === 'average' ? 'on' : ''}
                  aria-pressed={way === 'average'}
                  onClick={() => setWay('average')}
                >
                  Averaging
                </button>
              </div>
            )}
            <button type="button" onClick={record} data-break-record>
              Record the new contract
            </button>
          </div>
          <p className="muted small">
            Agreed with your lender? Record it: from your next payment the app counts with the new payment, in the
            outlook too.
          </p>
        </div>
      )}
    </section>
  );
}
