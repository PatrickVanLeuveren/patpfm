import { useState, type ReactNode } from 'react';
import { api, day, money, money0, monthYear, todayIs } from './api';
import { Art } from './art';
import { InlineMoney } from './inline';
import { useData } from './usedata';
import { BudgetBar } from './budgets';
import { payLink } from './paylink';

/**
 * Measure widgets: each belongs to a nudge rule and shows on a screen for as long as that rule's
 * condition holds. The text is the rule's own message; the picture shows the numbers behind it.
 */

const W = 320; // viewBox width of the drawings; they scale with the card

/** Predicted balance for the next 30 days against the buffer the user wants to keep. */
function BalanceDip({ d }: { d: any }) {
  const out = useData<any>('/outlook?days=30');
  const pts: { date: string; balance: number }[] = out.data?.projection ?? [];
  if (pts.length < 2) return <div className="viz-wait" />;
  const H = 120,
    top = 14,
    bottom = 22;
  const lo = Math.min(d.buffer, ...pts.map((p) => p.balance)),
    hi = Math.max(d.buffer, ...pts.map((p) => p.balance));
  const span = hi - lo || 1;
  const x = (i: number) => (i / (pts.length - 1)) * W;
  const y = (v: number) => top + (1 - (v - lo) / span) * (H - top - bottom);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.balance).toFixed(1)}`).join('');
  const low = pts.reduce((a, p, i) => (p.balance < a.p.balance ? { p, i } : a), { p: pts[0], i: 0 });
  const by = y(d.buffer);
  const right = low.i > pts.length * 0.6;
  return (
    <svg
      className="viz"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Predicted balance for 30 days. Lowest ${money0(low.p.balance)} on ${day(low.p.date)}; your buffer is ${money0(d.buffer)}.`}
    >
      <defs>
        <clipPath id="below-buffer">
          <rect x="0" y={by} width={W} height={H} />
        </clipPath>
        <linearGradient id="dip-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--bad)" stopOpacity=".35" />
          <stop offset="1" stopColor="var(--bad)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line}L${W},${by}L0,${by}Z`} fill="url(#dip-fill)" clipPath="url(#below-buffer)" />
      <line x1="0" x2={W} y1={by} y2={by} className="viz-ref" />
      <text x={right ? 0 : W} y={by - 5} textAnchor={right ? 'start' : 'end'} className="viz-label">
        Buffer {money0(d.buffer)}
      </text>
      <path d={line} className="viz-line" />
      <circle cx={x(low.i)} cy={y(low.p.balance)} r="5" className="viz-dot bad" />
      <text
        x={Math.min(W - 4, Math.max(4, x(low.i)))}
        y={Math.min(H - 4, y(low.p.balance) + 18)}
        textAnchor={right ? 'end' : 'start'}
        className="viz-value"
      >
        {money0(low.p.balance)} on {day(low.p.date)}
      </text>
      <text x="0" y={H - 2} className="viz-label">
        Today
      </text>
      <text x={W} y={H - 2} textAnchor="end" className="viz-label">
        {day(pts[pts.length - 1].date)}
      </text>
    </svg>
  );
}

/** This month's spending on a track: spent so far, where it is heading, and the band that is normal. */
function PaceTrack({ d }: { d: any }) {
  const max = Math.max(d.projected, d.high) * 1.08 || 1;
  const x = (v: number) => (Math.max(0, v) / max) * W;
  const y = 34,
    h = 14;
  const overRight = x(d.projected) > W * 0.7;
  return (
    <svg
      className="viz"
      viewBox={`0 0 ${W} 96`}
      role="img"
      aria-label={`Spent ${money0(d.spent)} by day ${d.day} of ${d.days}. Heading for ${money0(d.projected)}; normal is ${money0(d.low)} to ${money0(d.high)}.`}
    >
      <rect x="0" y={y} width={W} height={h} rx="7" className="viz-track" />
      <rect
        x={x(d.low)}
        y={y - 6}
        width={Math.max(2, x(d.high) - x(d.low))}
        height={h + 12}
        rx="6"
        className="viz-band"
      />
      <rect
        x={x(d.spent)}
        y={y}
        width={Math.max(0, x(d.projected) - x(d.spent))}
        height={h}
        rx="7"
        className="viz-heading"
      />
      <rect x="0" y={y} width={Math.max(4, x(d.spent))} height={h} rx="7" className="viz-fill" />
      <line x1={x(d.projected)} x2={x(d.projected)} y1={y - 10} y2={y + h + 10} className="viz-mark" />
      <text
        x={x(d.projected) + (overRight ? -6 : 6)}
        y={y - 14}
        textAnchor={overRight ? 'end' : 'start'}
        className="viz-value"
      >
        Heading for {money0(d.projected)}
      </text>
      <text x="0" y={y + h + 22} className="viz-label">
        Spent {money0(d.spent)} · day {d.day} of {d.days}
      </text>
      <text x={Math.min(W, x(d.high))} y={y + h + 38} textAnchor="end" className="viz-label">
        Normal {money0(d.low)} – {money0(d.high)}
      </text>
    </svg>
  );
}

/** Savings rate as a ring, with a tick at the level the rule aims for. */
function RateRing({ d, target }: { d: any; target: number | null }) {
  const r = 44,
    c = 2 * Math.PI * r,
    rate = d.rate ?? 0,
    share = Math.min(1, Math.max(0, rate / 100));
  const aim = target ?? 10,
    a = (Math.min(100, aim) / 100) * 2 * Math.PI - Math.PI / 2;
  return (
    <div className="viz-row">
      <svg
        className="viz ring"
        viewBox="0 0 120 120"
        role="img"
        aria-label={`Savings rate ${Math.round(rate)}% over the last three months; you aim for ${aim}%.`}
      >
        <circle cx="60" cy="60" r={r} className="viz-track ring" />
        {share > 0 && (
          <circle
            cx="60"
            cy="60"
            r={r}
            className="viz-fill ring"
            strokeDasharray={`${share * c} ${c}`}
            transform="rotate(-90 60 60)"
          />
        )}
        <line
          x1={60 + (r - 9) * Math.cos(a)}
          y1={60 + (r - 9) * Math.sin(a)}
          x2={60 + (r + 9) * Math.cos(a)}
          y2={60 + (r + 9) * Math.sin(a)}
          className="viz-mark"
        />
        <text x="60" y="60" textAnchor="middle" dominantBaseline="central" className="viz-big">
          {Math.round(rate)}%
        </text>
        <text x="60" y="82" textAnchor="middle" className="viz-label">
          aim {aim}%
        </text>
      </svg>
      <dl className="viz-facts">
        <div>
          <dt>In per month</dt>
          <dd>{money0(d.income / 3)}</dd>
        </div>
        <div>
          <dt>Out per month</dt>
          <dd>{money0(d.spending / 3)}</dd>
        </div>
        <div>
          <dt>{d.income >= d.spending ? 'Kept' : 'Short'}</dt>
          <dd>{money0(Math.abs(d.income - d.spending) / 3)}</dd>
        </div>
      </dl>
    </div>
  );
}

/** What the goals need each month next to what was left over each month. */
function GoalGap({ d }: { d: any }) {
  const max = Math.max(d.needed, d.leftOver, 1);
  const bar = (v: number) => `${Math.max(0, (v / max) * 100)}%`;
  return (
    <div
      className="viz-bars"
      role="img"
      aria-label={`Your goals need ${money0(d.needed)} a month; you had ${money0(d.leftOver)} left over a month.`}
    >
      <div>
        <span>Goals need</span>
        <i>
          <b className="need" style={{ width: bar(d.needed) }} />
        </i>
        <em>{money0(d.needed)}</em>
      </div>
      <div>
        <span>Left over</span>
        <i>
          <b className="have" style={{ width: bar(d.leftOver) }} />
        </i>
        <em>{money0(d.leftOver)}</em>
      </div>
      <p className="muted small">Per month, from the last 90 days.</p>
    </div>
  );
}

/** What changed in the income pattern: how it was, how it is now. */
function PatternChange({ d }: { d: any }) {
  return (
    <div className="viz-change" role="img" aria-label={`Before: ${d.before} Now: ${d.now}`}>
      <div>
        <span>Before</span>
        <p>{d.before}</p>
      </div>
      <i aria-hidden="true">↓</i>
      <div className="now">
        <span>Now</span>
        <p>{d.now}</p>
      </div>
    </div>
  );
}
/** What is left over before payday: one amount, with what it is measured against. */
function Spare({ d }: { d: any }) {
  return (
    <div
      className="viz-number"
      role="img"
      aria-label={`${money0(d.spare)} above your buffer of ${money0(d.buffer)}, ${d.daysLeft} days before your next income`}
    >
      <b>{money0(d.spare)}</b>
      <span>above your buffer of {money0(d.buffer)}</span>
      <span>
        {d.daysLeft} {d.daysLeft === 1 ? 'day' : 'days'} until your next income
      </span>
    </div>
  );
}
function RoundUps({ d }: { d: any }) {
  return (
    <div className="viz-art">
      <div className="viz-number" role="img" aria-label={`Round-ups in ${monthYear(d.month)}: ${money(d.amount)}`}>
        <b>{money(d.amount)}</b>
        <span>rounded up in {monthYear(d.month)}</span>
      </div>
      <Art name="round-ups" />
    </div>
  );
}
/** Ways to stay above zero, the cheapest first. */
function Fixes({ d }: { d: any }) {
  const text = (f: any) =>
    f.kind === 'spend_less' ? (
      <>
        Spend <b>{money0(f.perDay)} less a day</b> for {f.days} {f.days === 1 ? 'day' : 'days'}
      </>
    ) : f.kind === 'savings' ? (
      <>
        Move <b>{money0(f.amount)}</b> from {f.name}
      </>
    ) : (
      <>
        Pay <b>{f.name}</b> ({money0(f.amount)}, due {day(f.date)}) after{' '}
        {d.recoversOn ? day(d.recoversOn) : 'your next income'}
      </>
    );
  const note = (f: any) =>
    f.kind === 'spend_less'
      ? 'costs nothing'
      : f.kind === 'savings'
        ? 'costs nothing, shrinks your cushion'
        : 'ask first: a late payment can cost a fee';
  return (
    <div className="viz-fixes">
      <p className="viz-fixes-head">
        Lowest point <b>{money0(d.lowest)}</b> on {day(d.date)}
        {d.recoversOn && <> · income on {day(d.recoversOn)}</>}
      </p>
      {!d.fixes.length ? (
        <p className="muted small">No simple way out was found. Look at Outlook for what is coming.</p>
      ) : (
        <ol>
          {d.fixes.map((f: any, i: number) => (
            <li key={i}>
              <div>
                {f.kind === 'move_payment' && f.seriesId ? (
                  <a className="plain" href={`#recurring/${f.seriesId}`}>
                    {text(f)}
                  </a>
                ) : (
                  text(f)
                )}
                <span className="muted small">{note(f)}</span>
              </div>
              <span className={`status ${f.covers ? 'good' : ''}`}>
                {f.covers ? 'enough on its own' : 'part of it'}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
/** The budgets that are ahead of an even pace, each on its own track. */
function FastBudgets({ d }: { d: any }) {
  return (
    <div className="viz-budgets">
      {d.budgets.map((b: any) => (
        <div key={b.id}>
          <div className="row between small">
            <b>
              {b.icon} {b.name}
            </b>
            <span>
              {money0(b.spent)} of {money0(b.amount)}
            </span>
          </div>
          <BudgetBar b={b} />
          <span className="muted small">
            {b.left > 0 ? `${money0(b.weekly)} per week keeps it within budget` : `${money0(-b.left)} over`}
          </span>
        </div>
      ))}
    </div>
  );
}
/** Extra money that came in, and the part the app offers to set aside. */
function Windfall({ d }: { d: any }) {
  return (
    <div
      className="viz-number"
      role="img"
      aria-label={`${money0(d.amount)} from ${d.name} on ${day(d.date)}; ${d.share}% of it is ${money0(d.move)}`}
    >
      <b>{money0(d.amount)}</b>
      <span>
        from {d.name} on {day(d.date)}
      </span>
      <span>
        {d.share}% of it is {money0(d.move)}
      </span>
    </div>
  );
}
/** How long sooner, in words: 7 months, 2 years and 3 months. */
const sooner = (n: number) =>
  n >= 12
    ? `${Math.floor(n / 12)} year${n >= 24 ? 's' : ''}${n % 12 ? ` and ${n % 12} month${n % 12 > 1 ? 's' : ''}` : ''}`
    : `${n} month${n > 1 ? 's' : ''}`;
/**
 * The other way to use money that is offered to savings: repay it extra on the debt that costs the most
 * interest, with what that saves. The app works it out; the user pays it.
 */
const SAVINGS_FROM: Record<string, string> = {
  yours: 'the rate you filled in',
  bank: 'worked out from the interest your bank paid last year',
  assumed: 'an assumed rate: fill in yours',
};
function RepayChoice({ r, onRepay, onSaved }: { r: any; onRepay: () => void; onSaved: () => void }) {
  const what = [
    r.interestSaved ? `${money0(r.interestSaved)} less interest` : `${money0(r.monthlyLess)} less interest a month`,
    r.paymentsSooner ? `paid off ${sooner(r.paymentsSooner)} sooner` : null,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <div className="repay-choice" data-repay>
      <p className="small">
        <b>
          Or repay {money0(r.amount)} extra on {r.name}.
        </b>{' '}
        It costs {String(r.ratePct).replace(/\.0+$/, '')}% interest, while your savings earn {r.savingsPct}%: {what}
        {r.product === 'loan' && r.interestSaved && r.paymentsSooner ? ', with the same payment' : ''}.
      </p>
      <p className="small inline-line" data-repay-savings>
        Your savings earn:{' '}
        <InlineMoney
          prefKey="savingsInterestPct"
          label="the interest your savings earn"
          kind="rate"
          value={r.savingsPct}
          onSaved={onSaved}
        />{' '}
        <span className="muted">{SAVINGS_FROM[r.savingsSource]}</span>
      </p>
      <p className="muted small" data-repay-note>
        {r.note}
      </p>
      <div className="row">
        <button className="small" onClick={onRepay} data-repay-go>
          Repay {money0(r.amount)} extra
        </button>
      </div>
    </div>
  );
}
const SUGGEST: Record<string, (s: any) => string> = {
  income: () => 'Follow my income',
  fixed_day: (s) => `Start on day ${s.financialMonthDay}`,
  calendar: () => 'Use calendar months',
};

// ───────────── Widgets made from your own calculations ─────────────

/** A value of a calculation the way it reads best in a picture. */
const val = (v: any) =>
  v.type === 'money'
    ? money0(v.value)
    : v.type === 'percentage'
      ? `${Math.round(v.value * 10) / 10}%`
      : String(Math.round(v.value * 10) / 10);

function CustomNumber({ d }: { d: any }) {
  return (
    <div className="viz-number" role="img" aria-label={`${d.value.label}: ${val(d.value)}`}>
      <b>{val(d.value)}</b>
      <span>{d.value.label}</span>
    </div>
  );
}
function CustomProgress({ d }: { d: any }) {
  const share = d.target.value > 0 ? Math.min(1, Math.max(0, d.value.value / d.target.value)) : 0;
  return (
    <div
      className="viz-progress"
      role="img"
      aria-label={`${d.value.label} ${val(d.value)} of ${d.target.label} ${val(d.target)}`}
    >
      <div className="row between">
        <b>{val(d.value)}</b>
        <span className="muted small">of {val(d.target)}</span>
      </div>
      <i>
        <b style={{ width: `${share * 100}%` }} />
      </i>
      <div className="row between muted small">
        <span>{d.value.label}</span>
        <span>
          {Math.round(share * 100)}% of {d.target.label.toLowerCase()}
        </span>
      </div>
    </div>
  );
}
function CustomCompare({ d }: { d: any }) {
  const max = Math.max(Math.abs(d.a.value), Math.abs(d.b.value), 1);
  const bar = (v: number) => `${Math.max(0, (Math.abs(v) / max) * 100)}%`;
  return (
    <div className="viz-bars" role="img" aria-label={`${d.a.label} ${val(d.a)}; ${d.b.label} ${val(d.b)}`}>
      <div>
        <span>{d.a.label}</span>
        <i>
          <b className="need" style={{ width: bar(d.a.value) }} />
        </i>
        <em>{val(d.a)}</em>
      </div>
      <div>
        <span>{d.b.label}</span>
        <i>
          <b className="have" style={{ width: bar(d.b.value) }} />
        </i>
        <em>{val(d.b)}</em>
      </div>
    </div>
  );
}
function CustomBand({ d }: { d: any }) {
  const lo = Math.min(d.low.value, d.high.value),
    hi = Math.max(d.low.value, d.high.value);
  const max = Math.max(d.value.value, hi) * 1.08 || 1;
  const x = (v: number) => (Math.max(0, v) / max) * W;
  const y = 34,
    h = 14,
    right = x(d.value.value) > W * 0.7;
  return (
    <svg
      className="viz"
      viewBox={`0 0 ${W} 84`}
      role="img"
      aria-label={`${d.value.label} ${val(d.value)}; the range is ${val(d.low)} to ${val(d.high)}.`}
    >
      <rect x="0" y={y} width={W} height={h} rx="7" className="viz-track" />
      <rect x={x(lo)} y={y - 6} width={Math.max(2, x(hi) - x(lo))} height={h + 12} rx="6" className="viz-band" />
      <rect x="0" y={y} width={Math.max(4, x(d.value.value))} height={h} rx="7" className="viz-fill" />
      <text
        x={x(d.value.value) + (right ? -6 : 6)}
        y={y - 12}
        textAnchor={right ? 'end' : 'start'}
        className="viz-value"
      >
        {d.value.label} {val(d.value)}
      </text>
      <text x={Math.min(W, x(hi))} y={y + h + 24} textAnchor="end" className="viz-label">
        {d.low.label} {val(d.low)} – {d.high.label} {val(d.high)}
      </text>
    </svg>
  );
}
const CUSTOM: Record<string, (d: any) => ReactNode> = {
  number: (d) => <CustomNumber d={d} />,
  progress: (d) => <CustomProgress d={d} />,
  compare: (d) => <CustomCompare d={d} />,
  band: (d) => <CustomBand d={d} />,
};

const VISUAL: Record<string, (w: any) => ReactNode> = {
  financial_month_review: (w) => <PatternChange d={w.data} />,
  low_balance_ahead: (w) => <BalanceDip d={w.data} />,
  spending_pace: (w) => <PaceTrack d={w.data} />,
  savings_rate_low: (w) => <RateRing d={w.data} target={w.threshold} />,
  goals_underfunded: (w) => <GoalGap d={w.data} />,
  sweep_spare: (w) => <Spare d={w.data} />,
  round_ups: (w) => <RoundUps d={w.data} />,
  short_ahead: (w) => <Fixes d={w.data} />,
  budget_fast: (w) => <FastBudgets d={w.data} />,
  windfall: (w) => <Windfall d={w.data} />,
};
const hiddenKey = (key: string) => `pfm.widget.${key}.hidden`;

/** The widgets that apply to this screen today. Shows nothing when none do. */
export function Measures({ screen, onChange }: { screen: string; onChange?: () => void }) {
  const { data, reload } = useData<any[]>(`/widgets?screen=${screen}`);
  const answer = (action: string) =>
    api('/financial-months/review', { method: 'POST', body: { action } }).then(() => {
      reload();
      onChange?.();
    });
  const [, bump] = useState(0);
  const [note, setNote] = useState<Record<string, string>>({});
  // Moving money is asked from the bank; the widget goes away once the offer is answered.
  const move = (key: string, action: 'transfer' | 'skip') =>
    api(`/measures/${key}/answer`, { method: 'POST', body: { action } })
      .then(() => {
        reload();
        onChange?.();
      })
      .catch((e) => setNote((n) => ({ ...n, [key]: e.message })));
  // An extra repayment is noted, then paid through Pay, filled in with the lender's account when the bank data shows it.
  const repay = (key: string) =>
    api(`/measures/${key}/answer`, { method: 'POST', body: { action: 'repay' } })
      .then((r: any) => {
        if (r.pay.iban)
          location.hash = payLink({ iban: r.pay.iban, name: r.pay.name, amount: r.pay.amount, desc: r.pay.desc });
        else {
          setNote((n) => ({
            ...n,
            [key]: `Noted. Pay ${money0(r.amount)} to ${r.pay.name} at your lender: the bank data does not show their account.`,
          }));
          reload();
          onChange?.();
        }
      })
      .catch((e) => setNote((n) => ({ ...n, [key]: e.message })));
  const today = todayIs();
  const draw = (w: any) => (w.custom ? CUSTOM[w.visual]?.(w.data) : VISUAL[w.key]?.(w));
  const show = (data ?? []).filter(
    (w) => (w.custom ? CUSTOM[w.visual] : VISUAL[w.key]) && localStorage.getItem(hiddenKey(w.key)) !== today,
  );
  if (!show.length) return null;
  return (
    <div className={`measures n${Math.min(show.length, 2)}`}>
      {show.map((w) => (
        <section key={w.key} className={`card measure ${w.custom ? 'm-custom' : `m-${w.key}`}`} aria-label={w.title}>
          {/* A calculation that has not got what it needs yet says so instead of drawing its picture. */}
          {!w.notice && <div className="measure-viz">{draw(w)}</div>}
          <div className="measure-text">
            <h2>{w.title}</h2>
            <p {...(w.notice ? { 'data-widget-notice': true, className: 'muted' } : {})}>{w.body}</p>
            {w.key === 'financial_month_review' && (
              <div className="row wrap">
                {w.data.suggest && (
                  <button className="primary small" onClick={() => answer('apply')}>
                    {SUGGEST[w.data.suggest.financialMonth](w.data.suggest)}
                  </button>
                )}
                {screen !== 'preferences' && (
                  <a className="button small" href="#preferences">
                    Open preferences
                  </a>
                )}
                <button className="small" onClick={() => answer('dismiss')}>
                  Got it
                </button>
              </div>
            )}
            {w.key === 'windfall' && (
              <p className="small inline-line" data-windfall-share>
                Share of extra money you set aside:{' '}
                <InlineMoney
                  prefKey="windfallShare"
                  label="the share of extra money to set aside"
                  kind="percentage"
                  value={w.data.share}
                  onSaved={() => {
                    reload();
                    onChange?.();
                  }}
                />
              </p>
            )}
            {w.movable && (
              <div className="row wrap">
                <button className="primary small" disabled={!w.data.to} onClick={() => move(w.key, 'transfer')}>
                  {w.data.to
                    ? `Move ${w.data.move ? money0(w.data.move) : 'it'} to ${w.data.to}`
                    : 'Move it to savings'}
                </button>
                <button className="small" onClick={() => move(w.key, 'skip')}>
                  Not this time
                </button>
              </div>
            )}
            {w.movable && !w.data.to && (
              <p className="small">
                Add a savings account under <a href="#preferences">Preferences</a> first: that is where it goes.
              </p>
            )}
            {w.data?.repay && (
              <RepayChoice
                r={w.data.repay}
                onRepay={() => repay(w.key)}
                onSaved={() => {
                  reload();
                  onChange?.();
                }}
              />
            )}
            {note[w.key] && (
              <p className="error small" role="alert">
                {note[w.key]}
              </p>
            )}
            <div className="row">
              {w.custom ? (
                <a
                  className="link small"
                  href={`#calculations/${w.calculationId}`}
                  title={`Made from your calculation "${w.calculation}"`}
                >
                  Change this widget
                </a>
              ) : (
                <a className="link small" href={`#nudges/rule-${w.ruleId}`} title={`Shown by your rule "${w.rule}"`}>
                  Change this rule
                </a>
              )}
              <button
                className="link small"
                onClick={() => {
                  localStorage.setItem(hiddenKey(w.key), today);
                  bump((n) => n + 1);
                }}
              >
                Hide for today
              </button>
            </div>
          </div>
        </section>
      ))}
    </div>
  );
}

/** Calculation results pinned to a screen. Shows nothing when none are pinned. */
export function Tiles({ slot }: { slot: string }) {
  const { data } = useData<any[]>(`/placements?slot=${slot}`);
  if (!data?.length) return null;
  return (
    <div className="tiles">
      {data.map((p) => (
        <a
          key={p.id}
          className="card tile"
          href={`#calculations/${p.calculationId}`}
          title={p.description ?? 'Open the calculation'}
        >
          <span className="muted small">{p.name}</span>
          <b className={p.error ? 'error' : ''}>{p.error ? 'Needs fixing' : p.text}</b>
        </a>
      ))}
    </div>
  );
}
