import { useRef, useState } from 'react';
import { api, day, money, money0 } from './api';
import { locale, rich, t } from './i18n';
import { useData } from './usedata';
import { ticks, Tip, useWidth, ValueAxis } from './charts';
import { Loading } from './pages';
import { StartProduct } from './productstart';
import { InvestRoom } from './investroom';

/** Fixed colours per entity, never by rank: four hues, the rest folds into Other. */
const COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)'];
const OTHER = 'var(--muted)';
const ASSET_ORDER = ['shares', 'bonds', 'property'];
const REGION_ORDER = ['north_america', 'europe', 'asia_pacific', 'emerging'];
const signed = (c: number) => `${c >= 0 ? '+' : '−'}${money0(Math.abs(c))}`;
const pctOf = (part: number, whole: number) =>
  whole ? `${part >= 0 ? '+' : '−'}${Math.abs(Math.round((part / whole) * 1000) / 10).toLocaleString(locale)}%` : '';

interface Share {
  key: string;
  label: string;
  value: number;
  pct: number;
}
interface Fund {
  id: string;
  name: string;
  asset: string;
  ter: number;
  price: number;
}

/** The Investments page: what the index funds behind the plans are worth, and how the portfolio is spread. */
export function InvestmentsPage() {
  const { data, error, reload } = useData<any>('/investments');
  if (!data) return <Loading error={error} />;
  const totals = data.totals,
    plans: any[] = data.plans;
  // The colour of a fund follows its place in the list of funds, so it stays the same when values move.
  const fundOrder: string[] = data.funds
    .map((f: Fund) => f.id)
    .filter((id: string) => data.composition?.byFund.some((s: Share) => s.key === id));
  const yours = plans.filter((p) => p.yours);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t('Your investments')}</h1>
          <p className="muted">
            {t(
              'The index funds behind your investment plans: what they are worth and how your money is spread, worked out from your deposits and the split you set.',
            )}
          </p>
        </div>
      </div>
      {!plans.length ? (
        <NoPlan />
      ) : (
        <>
          {totals && (
            <div className="stats" data-invest-totals>
              <Tile
                label={t('Worth now')}
                value={money0(totals.value)}
                note={t('at the prices of {date}', { date: day(data.pricesOn) })}
              />
              <Tile label={t('Paid in')} value={money0(totals.putIn)} note={t('your deposits, minus what came back')} />
              <Tile
                label={t('Result')}
                value={signed(totals.result)}
                note={t('{pct} on what you put in', { pct: pctOf(totals.result, totals.putIn) })}
              />
              <Tile
                label={t('Fund costs a year')}
                value={money0(totals.costsYear)}
                note={t('ongoing charges, taken from the price')}
              />
            </div>
          )}
          <p className="card notice small" data-invest-emulated>
            {rich(
              'Prices come from an <b>emulated price feed</b>, not from the market: the figures show how it works, not what your funds are really worth.',
              { b: (text) => <b>{text}</b> },
            )}
            {yours.length ? (
              <>
                {' '}
                {t("Your provider's app has the real value; you last noted {values}.", {
                  values: yours
                    .map((p) => t('{amount} on {date}', { amount: money0(p.yours.value), date: day(p.yours.on) }))
                    .join(', '),
                })}
              </>
            ) : null}
          </p>
          {data.history?.length > 1 && <ValueCard history={data.history} returns={data.returns} />}
          {data.composition && (
            <section className="card" data-invest-composition>
              <h2>{t('How it is spread')}</h2>
              <Spread title={t('By fund')} rows={data.composition.byFund} color={(k) => colorFor(k, fundOrder)} />
              <Spread
                title={t('Shares and bonds')}
                rows={data.composition.byAsset}
                color={(k) => colorFor(k, ASSET_ORDER)}
              />
              <Spread
                title={t('By region')}
                rows={data.composition.byRegion}
                color={(k) => colorFor(k, REGION_ORDER)}
              />
              <p className="muted small">
                {t(
                  "A fund's region spread is the fund house's own, for the whole fund. Shares go up and down more than bonds.",
                )}
              </p>
            </section>
          )}
          {plans.map((p) => (
            <PlanCard key={p.id} plan={p} funds={data.funds} fundOrder={fundOrder} reload={reload} />
          ))}
          <p className="muted small">
            {t('These are your own numbers, not advice. Investing carries risk: the value can go down as well as up.')}
          </p>
          <details className="card add-more" data-add-more="investment">
            <summary>{t('Another investment plan?')}</summary>
            <StartProduct kind="investment" />
          </details>
        </>
      )}
    </>
  );
}

const colorFor = (key: string, order: string[]) => {
  const i = order.indexOf(key);
  return i >= 0 && i < COLORS.length ? COLORS[i] : OTHER;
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

/** One dimension as a single 100% bar, with every part named next to its share and value. */
function Spread({ title, rows, color }: { title: string; rows: Share[]; color: (key: string) => string }) {
  return (
    <figure className="spread" data-spread={title}>
      <figcaption>
        <b>{title}</b>
      </figcaption>
      <div
        className="spread-bar"
        role="img"
        aria-label={`${title}: ${rows.map((r) => `${r.label} ${r.pct}%`).join(', ')}`}
      >
        {rows.map((r) => (
          <span
            key={r.key}
            style={{ flexGrow: r.value, background: color(r.key) }}
            title={`${r.label}: ${r.pct}%, ${money0(r.value)}`}
          />
        ))}
      </div>
      <ul className="spread-key">
        {rows.map((r) => (
          <li key={r.key}>
            <i className="key-box" style={{ background: color(r.key) }} aria-hidden="true" />
            <span>{r.label}</span>
            <b className="num">{r.pct.toLocaleString(locale)}%</b>
            <span className="muted num">{money0(r.value)}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

function PlanCard({
  plan,
  funds,
  fundOrder,
  reload,
}: {
  plan: any;
  funds: Fund[];
  fundOrder: string[];
  reload: () => void;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <section className="card plan-card" data-plan={plan.id}>
      <div className="card-head">
        <h2>
          {plan.name}
          {plan.example && <span className="tag">{t('example figures')}</span>}
        </h2>
        <a className="small" href={`#recurring/${plan.id}`}>
          {t('The plan ›')}
        </a>
      </div>
      <p className="muted small">
        {plan.firstOn
          ? t('{monthly} a month since {date}; {putIn} put in so far.', {
              monthly: money(plan.monthly),
              date: dayYear(plan.firstOn),
              putIn: money0(plan.putIn),
            })
          : t('{monthly} a month; {putIn} put in so far.', {
              monthly: money(plan.monthly),
              putIn: money0(plan.putIn),
            })}
      </p>
      {editing || !plan.funds ? (
        <SplitForm
          plan={plan}
          funds={funds}
          onDone={() => {
            setEditing(false);
            reload();
          }}
          onCancel={plan.funds ? () => setEditing(false) : undefined}
        />
      ) : (
        <>
          <div className="table-wrap">
            <table className="mortgage-parts holdings">
              <thead>
                <tr>
                  <th>{t('Fund')}</th>
                  <th className="right">{t('Of each deposit')}</th>
                  <th className="right">{t('Units')}</th>
                  <th className="right">{t('Price')}</th>
                  <th className="right">{t('Worth')}</th>
                  <th className="right">{t('Paid in')}</th>
                  <th className="right">{t('Result')}</th>
                </tr>
              </thead>
              <tbody>
                {plan.funds.map((f: any) => (
                  <tr key={f.fund} data-holding={f.fund}>
                    <td>
                      <i className="key-box" style={{ background: colorFor(f.fund, fundOrder) }} aria-hidden="true" />
                      <b>{f.name}</b>
                      <div className="muted small">
                        {t('{asset} · {pct}% costs a year', {
                          asset: f.asset === 'shares' ? t('shares') : f.asset === 'bonds' ? t('bonds') : t('property'),
                          pct: funds.find((x) => x.id === f.fund)?.ter.toLocaleString(locale) ?? '',
                        })}
                      </div>
                    </td>
                    <td className="right num" data-label={t('Of each deposit')}>
                      {f.weight}%
                    </td>
                    <td className="right num" data-label={t('Units')}>
                      {f.units.toLocaleString(locale, { maximumFractionDigits: 4 })}
                    </td>
                    <td className="right num" data-label={t('Price')}>
                      {money(f.price)}
                    </td>
                    <td className="right num" data-label={t('Worth')}>
                      <b>{money0(f.value)}</b>
                    </td>
                    <td className="right num" data-label={t('Paid in')}>
                      {money0(f.putIn)}
                    </td>
                    <td className={`right num ${f.result >= 0 ? 'good-text' : ''}`} data-label={t('Result')}>
                      {signed(f.result)}
                      <div className="muted small">{pctOf(f.result, f.putIn)}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            {t(
              "Each deposit buys the funds by this split at that day's price; money that came back sells the same share of each.",
            )}{' '}
            <button type="button" className="link" onClick={() => setEditing(true)} data-split-change>
              {t('Change the split')}
            </button>
          </p>
        </>
      )}
    </section>
  );
}

/** Which funds a plan buys, and what share of each deposit. */
function SplitForm({
  plan,
  funds,
  onDone,
  onCancel,
}: {
  plan: any;
  funds: Fund[];
  onDone: () => void;
  onCancel?: () => void;
}) {
  const [rows, setRows] = useState<{ fund: string; weight: string }[]>(
    plan.funds?.map((f: any) => ({ fund: f.fund, weight: String(f.weight) })) ?? [{ fund: funds[0].id, weight: '100' }],
  );
  const [error, setError] = useState<string | null>(null);
  const total = rows.reduce((s, r) => s + (Number(r.weight) || 0), 0);
  const set = (i: number, k: 'fund' | 'weight', v: string) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    api(`/investments/${plan.id}/funds`, {
      method: 'PUT',
      body: { funds: rows.map((r) => ({ fund: r.fund, weight: Number(r.weight) })) },
    })
      .then(onDone)
      .catch((err) => setError(err.message));
  };
  const free = funds.filter((f) => !rows.some((r) => r.fund === f.id));
  return (
    <form onSubmit={save} className="split-form" data-split-form>
      <p className="small">
        {plan.funds
          ? t('Change which funds your plan buys.')
          : t(
              "Which index funds does this plan buy? Look it up in your provider's app and set the share of each deposit.",
            )}
      </p>
      {rows.map((r, i) => (
        <div className="row split-row" key={i}>
          <select aria-label={t('Fund')} value={r.fund} onChange={(e) => set(i, 'fund', e.target.value)}>
            {funds
              .filter((f) => f.id === r.fund || !rows.some((x) => x.fund === f.id))
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
          </select>
          <label className="pct-in">
            <input
              inputMode="numeric"
              aria-label={t('Share of each deposit, in percent')}
              value={r.weight}
              onChange={(e) => set(i, 'weight', e.target.value.replace(/[^0-9]/g, ''))}
            />
            %
          </label>
          {rows.length > 1 && (
            <button
              type="button"
              className="link"
              onClick={() => setRows(rows.filter((_, j) => j !== i))}
              aria-label={t('Remove {name}', { name: funds.find((f) => f.id === r.fund)?.name ?? '' })}
            >
              {t('Remove')}
            </button>
          )}
        </div>
      ))}
      <p className={`small ${total === 100 ? 'muted' : ''}`} data-split-total>
        {total !== 100 ? t('Together {total}%: this must be 100%', { total }) : t('Together {total}%', { total })}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="row split-actions">
        {free.length > 0 && rows.length < 6 && (
          <button
            type="button"
            onClick={() => setRows([...rows, { fund: free[0].id, weight: String(Math.max(0, 100 - total)) }])}
          >
            {t('Add a fund')}
          </button>
        )}
        <button type="submit" className="primary" disabled={total !== 100}>
          {t('Save the split')}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel}>
            {t('Cancel')}
          </button>
        )}
      </div>
      <p className="muted small">
        {t(
          'The funds are those of a made-up fund house, with emulated prices. The app uses the split for your own overview only.',
        )}
      </p>
    </form>
  );
}

function NoPlan() {
  return (
    <>
      <InvestRoom />
      <section className="card" data-no-plan>
        <h2>{t('Add your investments')}</h2>
        <p>
          {rich(
            'Do you put money into an investment account regularly? Pick that payment and answer <i>Is this an investment plan?</i> with yes. Then come back here to set which funds it buys.',
            { i: (text) => <i>{text}</i> },
          )}
        </p>
        <StartProduct kind="investment" />
        <p className="muted small">
          {rich(
            'Want to see how it works first? Under Preferences → Start again, the example couple <i>Living together, renting</i> has an index fund plan.',
            { i: (text) => <i>{text}</i> },
          )}
        </p>
      </section>
    </>
  );
}

interface Point {
  date: string;
  value: number;
  putIn: number;
}
const monthShort = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString(locale, { month: 'short', year: '2-digit', timeZone: 'UTC' });
const dayYear = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** How the value developed against what was put in, with the returns. */
function ValueCard({ history, returns }: { history: Point[]; returns: any }) {
  const long = history.length > 60;
  const [range, setRange] = useState<'year' | 'all'>('all');
  const from =
    range === 'year' ? history[history.length - 1].date.replace(/^(\d{4})/, (y) => String(Number(y) - 1)) : '';
  const data = history.filter((p) => p.date >= from);
  const last = data[data.length - 1],
    first = data[0];
  const gain = last.value - last.putIn;
  return (
    <section className="card" data-invest-history>
      <div className="card-head row-between">
        <h2>{t('How the value developed')}</h2>
        {long && (
          <div className="seg" role="group" aria-label={t('Period')}>
            {(
              [
                ['year', t('1 year')],
                ['all', t('All')],
              ] as const
            ).map(([k, v]) => (
              <button
                key={k}
                type="button"
                className={range === k ? 'on' : ''}
                aria-pressed={range === k}
                onClick={() => setRange(k)}
              >
                {v}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="stats compact" data-invest-returns>
        <div>
          <span className="muted small">{t('Worth against put in')}</span>
          <b className={gain >= 0 ? 'good-text' : ''}>{signed(gain)}</b>
          <small className="muted">
            {t('{pct}, since {date}', { pct: pctOf(gain, last.putIn), date: dayYear(history[0].date) })}
          </small>
        </div>
        {returns?.year && (
          <div>
            <span className="muted small">{t('Last 12 months')}</span>
            <b className={returns.year.gain >= 0 ? 'good-text' : ''}>{signed(returns.year.gain)}</b>
            <small className="muted">
              {t('change in value, not counting the {amount} you put in', { amount: money0(returns.year.putIn) })}
            </small>
          </div>
        )}
        <div>
          <span className="muted small">{t('Return a year')}</span>
          <b>
            {returns?.moneyWeightedPct != null
              ? `${returns.moneyWeightedPct >= 0 ? '+' : '−'}${Math.abs(returns.moneyWeightedPct).toLocaleString(locale)}%`
              : '—'}
          </b>
          <small className="muted">
            {returns?.moneyWeightedPct != null
              ? t('money-weighted: counts when each deposit went in')
              : t('shown after a year of deposits')}
          </small>
        </div>
      </div>
      <ValueChart data={data} />
      <p className="muted small">
        {range === 'year'
          ? t(
              'From {date}: worth at the emulated prices of each week, against what was put in up to then. The split you set counts for every deposit, also the earlier ones. Past results are no guide to what comes.',
              { date: dayYear(first.date) },
            )
          : t(
              'Worth at the emulated prices of each week, against what was put in up to then. The split you set counts for every deposit, also the earlier ones. Past results are no guide to what comes.',
            )}
      </p>
    </section>
  );
}

/** Two lines on one euro axis: what it was worth and what was put in, each named at its end. */
function ValueChart({ data, height = 240 }: { data: Point[]; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const { ref: box, width: W } = useWidth();
  const n = data.length;
  const ys = data.flatMap((d) => [d.value, d.putIn]);
  const marks = ticks(0, Math.max(1, ...ys), 4, true);
  const hi = Math.max(1, ...ys, marks[marks.length - 1]);
  const compact = hi >= 1_000_000;
  const pad = { l: compact ? 44 : 54, r: 12, t: 14, b: 24 };
  const X = (i: number) => pad.l + (i / Math.max(1, n - 1)) * (W - pad.l - pad.r);
  const Y = (v: number) => pad.t + (1 - v / hi) * (height - pad.t - pad.b);
  const path = (pick: (d: Point) => number) =>
    data.map((d, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(pick(d)).toFixed(1)}`).join(' ');
  // Put in goes up in steps: flat until the next deposit.
  const steps = data
    .map(
      (d, i) =>
        `${i ? `L${X(i).toFixed(1)},${Y(data[i - 1].putIn).toFixed(1)} L` : 'M'}${X(i).toFixed(1)},${Y(d.putIn).toFixed(1)}`,
    )
    .join(' ');
  const at = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    return Math.max(
      0,
      Math.min(
        n - 1,
        Math.round((((clientX - r.left) / r.width) * W - pad.l) / ((W - pad.l - pad.r) / Math.max(1, n - 1))),
      ),
    );
  };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const by = (e.shiftKey ? 4 : 1) * (e.key === 'ArrowRight' ? 1 : -1);
      setHover((h) => Math.max(0, Math.min(n - 1, (h ?? n - 1) + by)));
    }
    if (e.key === 'Escape') setHover(null);
  };
  // A label at the first point of a month, as many as fit.
  const starts = data
    .map((d, i) => ({ d, i }))
    .filter(({ d, i }) => i === 0 || d.date.slice(0, 7) !== data[i - 1].date.slice(0, 7));
  const every = Math.max(1, Math.ceil(starts.length / Math.max(2, Math.floor((W - pad.l) / 70))));
  const h = hover !== null ? data[hover] : null,
    last = data[n - 1];
  const apart = Math.abs(Y(last.value) - Y(last.putIn)) >= 14;
  return (
    <div className="chart" ref={box}>
      <div className="legend">
        <span>
          <i className="k-line" style={{ borderTopColor: 'var(--s1)' }} />
          {t('Worth')}
        </span>
        <span>
          <i className="k-line" style={{ borderTopColor: 'var(--s2)' }} />
          {t('Paid in')}
        </span>
      </div>
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${height}`}
        tabIndex={0}
        onKeyDown={key}
        onBlur={() => setHover(null)}
        onMouseMove={(e) => setHover(at(e.clientX))}
        onMouseLeave={() => setHover(null)}
        role="img"
        aria-label={t(
          'What it was worth and what was put in, week by week, from {date}: now {value} worth, {putIn} put in. Use the arrow keys to read a week.',
          { date: dayYear(data[0].date), value: money0(last.value), putIn: money0(last.putIn) },
        )}
      >
        <ValueAxis marks={marks} Y={Y} x1={pad.l} x2={W - pad.r} compact={compact} />
        <path d={steps} fill="none" style={{ stroke: 'var(--s2)' }} strokeWidth={2} strokeLinejoin="round" />
        <path
          d={path((d) => d.value)}
          fill="none"
          style={{ stroke: 'var(--s1)' }}
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {starts
          .filter((_, k) => (starts.length - 1 - k) % every === 0)
          .map(({ d, i }) => (
            <text key={i} x={X(i)} y={height - 7} textAnchor="middle" className="tick">
              {monthShort(d.date)}
            </text>
          ))}
        {apart && hover === null && (
          <>
            <text
              x={X(n - 1) - 4}
              y={Y(last.value) + (last.value >= last.putIn ? -8 : 16)}
              textAnchor="end"
              className="tick end-label"
            >
              {t('Worth {amount}', { amount: money0(last.value) })}
            </text>
            <text
              x={X(n - 1) - 4}
              y={Y(last.putIn) + (last.value >= last.putIn ? 16 : -8)}
              textAnchor="end"
              className="tick end-label"
            >
              {t('Paid in {amount}', { amount: money0(last.putIn) })}
            </text>
          </>
        )}
        {h && hover !== null && (
          <g>
            <line x1={X(hover)} x2={X(hover)} y1={pad.t} y2={height - pad.b} className="cross" />
            <circle cx={X(hover)} cy={Y(h.putIn)} r={4} style={{ fill: 'var(--s2)' }} strokeWidth={2} />
            <circle cx={X(hover)} cy={Y(h.value)} r={4} style={{ fill: 'var(--s1)' }} strokeWidth={2} />
          </g>
        )}
      </svg>
      {h && hover !== null && (
        <Tip x={Math.min(100 - 10000 / W, Math.max(10000 / W, (X(hover) / W) * 100))} y={22}>
          <span>{t('Week of {date}', { date: dayYear(h.date) })}</span>
          <b>
            {rich('{amount} <small>worth</small>', { amount: money0(h.value), small: (text) => <small>{text}</small> })}
          </b>
          <span>{t('{amount} put in · {result}', { amount: money0(h.putIn), result: signed(h.value - h.putIn) })}</span>
        </Tip>
      )}
    </div>
  );
}
