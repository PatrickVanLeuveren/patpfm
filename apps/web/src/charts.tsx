import { useEffect, useRef, useState } from 'react';
import { locale, rich, t } from './i18n';

const BLUE = 'currentColor'; // marks take the theme's single chart hue from CSS

export function Tip({ x, y, children }: { x: number; y: number; children: React.ReactNode }) {
  return (
    <div className="tip" style={{ left: `${x}%`, top: y }}>
      {children}
    </div>
  );
}

/** Axis labels: full under €10,000, compact from there. */
export const axisMoney = (cents: number, compact: boolean) =>
  Math.abs(cents) < 1
    ? '€0'
    : compact
      ? `€${(cents / 100000).toLocaleString(locale, { maximumFractionDigits: 1 })}K`
      : `${cents < 0 ? '−' : ''}€${Math.round(Math.abs(cents) / 100).toLocaleString(locale)}`;

/** Round steps for the value axis: about four lines (or `lines`), on 1, 2, 2.5 or 5 times a power of ten. */
export function ticks(lo: number, hi: number, lines = 4, cover = false): number[] {
  const span = hi - lo || 1,
    raw = span / lines,
    pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 0.001; v += step) out.push(Math.round(v) || 0);
  // With `cover` the top line lies on or above the highest value, so nothing sticks out of the scale.
  if (cover && out[out.length - 1] < hi) out.push(Math.round(out[out.length - 1] + step));
  return out;
}

/** The real width of the chart, so text keeps its size on a phone and the axis labels stay readable. */
export function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

/** The value axis: a labelled line per round step. */
export function ValueAxis({
  marks,
  Y,
  x1,
  x2,
  compact,
}: {
  marks: number[];
  Y: (v: number) => number;
  x1: number;
  x2: number;
  compact: boolean;
}) {
  return (
    <>
      {marks.map((v) => (
        <g key={v}>
          <line x1={x1} x2={x2} y1={Y(v)} y2={Y(v)} className={v === 0 ? 'axis' : 'grid'} />
          <text x={x1 - 8} y={Y(v) + 4} textAnchor="end" className="tick num">
            {axisMoney(v, compact)}
          </text>
        </g>
      ))}
    </>
  );
}

/**
 * Vertical bars for a short time series. One measure, one hue, euros up the side on round steps.
 * The last bar can be marked as partial; with `onPick` a bar can be chosen and chosen again to let go.
 */
export function Bars({
  data,
  format,
  height = 200,
  partialLast,
  selected = null,
  onPick,
}: {
  data: { label: string; value: number; title?: string }[];
  format: (v: number) => string;
  height?: number;
  partialLast?: boolean;
  selected?: number | null;
  onPick?: (i: number) => void;
}) {
  const { ref, width: W } = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const marks = ticks(0, Math.max(1, ...data.map((d) => d.value)), 5, true);
  const max = marks[marks.length - 1];
  const compact = max >= 1_000_000;
  const pad = { l: compact ? 44 : 54, r: 6, t: 20, b: 24 };
  const step = (W - pad.l - pad.r) / Math.max(1, data.length);
  const bw = Math.max(3, Math.min(24, step - 2));
  const Y = (v: number) => height - pad.b - (v / max) * (height - pad.t - pad.b);
  // Every label when they fit, otherwise every second or third, counted back from the newest.
  const every = Math.max(1, Math.ceil(30 / step));
  const shown = (i: number) => data[i].label && (selected === i || (data.length - 1 - i) % every === 0);
  const strong = hover ?? selected;
  return (
    <div className="chart" ref={ref}>
      <svg
        viewBox={`0 0 ${W} ${height}`}
        role="img"
        aria-label={t('Bar chart, from {low} to {high}', { low: axisMoney(0, compact), high: axisMoney(max, compact) })}
      >
        <ValueAxis marks={marks} Y={Y} x1={pad.l} x2={W - pad.r} compact={compact} />
        {data.map((d, i) => {
          const x = pad.l + i * step + (step - bw) / 2,
            bh = Math.max(d.value ? 2 : 0, Y(0) - Y(d.value)),
            y = Y(0) - bh;
          const rr = Math.min(4, bh, bw / 2);
          const pick = onPick
            ? {
                role: 'button',
                tabIndex: 0,
                'aria-pressed': selected === i,
                'aria-label': `${d.title ?? d.label}: ${format(d.value)}`,
                onClick: () => onPick(i),
                onKeyDown: (e: React.KeyboardEvent) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onPick(i);
                  }
                },
              }
            : {};
          return (
            <g
              key={i}
              className={onPick ? 'bar pick' : 'bar'}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              {...pick}
            >
              <rect x={pad.l + i * step} y={0} width={step} height={height} fill="transparent" />
              <path
                d={`M${x},${y + bh} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + bw - rr} Q${x + bw},${y} ${x + bw},${y + rr} V${y + bh} Z`}
                fill={BLUE}
                opacity={
                  strong === null || strong === i || selected === i
                    ? partialLast && i === data.length - 1
                      ? 0.5
                      : 1
                    : 0.3
                }
              />
              {selected === i && hover === null && (
                <text
                  x={Math.max(pad.l + 20, Math.min(W - pad.r - 20, x + bw / 2))}
                  y={y - 6}
                  textAnchor="middle"
                  className="tick on num"
                >
                  {format(d.value)}
                </text>
              )}
              {shown(i) && (
                <text
                  x={pad.l + i * step + step / 2}
                  y={height - 7}
                  textAnchor="middle"
                  className={selected === i ? 'tick on' : 'tick'}
                >
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <Tip x={Math.min(100 - 9000 / W, Math.max(9000 / W, ((pad.l + hover * step + step / 2) / W) * 100))} y={0}>
          <b>{format(data[hover].value)}</b>
          <span>{data[hover].title ?? data[hover].label}</span>
        </Tip>
      )}
      {partialLast && <div className="chart-note">{t('The last bar is the month so far.')}</div>}
    </div>
  );
}

/** Line with a crosshair. Used for the projected balance; a zero line appears when the balance dips below it. */
export function Line({
  data,
  format,
  label,
  markers = [],
  reference,
  height = 220,
}: {
  data: { x: string; y: number }[];
  format: (v: number) => string;
  label: (x: string) => string;
  markers?: { x: string; text: string; tone?: 'warn' }[];
  reference?: { y: number; text: string };
  height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const { ref: box, width: W } = useWidth();
  const ys = [...data.map((d) => d.y), ...(reference ? [reference.y] : [])];
  const marks = ticks(Math.min(0, ...ys), Math.max(...ys, 1));
  const lo = Math.min(0, ...ys, marks[0]),
    hi = Math.max(...ys, 1, marks[marks.length - 1]);
  const compact = Math.max(Math.abs(lo), Math.abs(hi)) >= 1_000_000;
  const pad = { l: compact ? 44 : 54, r: 8, t: 16, b: 24 };
  const X = (i: number) => pad.l + (i / Math.max(1, data.length - 1)) * (W - pad.l - pad.r);
  const Y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (height - pad.t - pad.b);
  const path = data.map((d, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(d.y).toFixed(1)}`).join(' ');
  const move = (e: React.MouseEvent) => {
    const rect = ref.current!.getBoundingClientRect();
    const i = Math.round(
      (((e.clientX - rect.left) / rect.width) * W - pad.l) / ((W - pad.l - pad.r) / Math.max(1, data.length - 1)),
    );
    setHover(Math.max(0, Math.min(data.length - 1, i)));
  };
  const days = data
    .map((d, i) => ({ d, i }))
    .filter(({ i }) => i % Math.ceil(data.length / Math.max(2, Math.floor((W - pad.l) / 90))) === 0);
  // Marker labels take two rows; one that still does not fit keeps its line, and its text shows in the tooltip.
  // Warnings get their place first.
  const taken: [number, number][][] = [[], []];
  const placed = markers
    .map((m) => ({ m, i: data.findIndex((d) => d.x === m.x) }))
    .filter((p) => p.i >= 0)
    .sort((a, b) => Number(!!b.m.tone) - Number(!!a.m.tone) || a.i - b.i)
    .map((p) => {
      const width = p.m.text.length * 6.2,
        x = Math.max(pad.l, Math.min(X(p.i) + 4, W - pad.r - width));
      const row = taken.findIndex((r) => r.every(([a, b]) => x + width + 6 < a || x > b + 6));
      if (row >= 0) taken[row].push([x, x + width]);
      return { ...p, x, row };
    });
  const tipMarks = hover === null ? [] : markers.filter((m) => m.x === data[hover].x);
  return (
    <div className="chart" ref={box}>
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${height}`}
        onMouseMove={move}
        onMouseLeave={() => setHover(null)}
        role="img"
        aria-label={t('Line chart')}
      >
        <ValueAxis marks={marks} Y={Y} x1={pad.l} x2={W - pad.r} compact={compact} />
        <path d={`${path} L${X(data.length - 1)},${Y(0)} L${X(0)},${Y(0)} Z`} fill={BLUE} opacity={0.08} />
        <path d={path} fill="none" stroke={BLUE} strokeWidth={2} strokeLinejoin="round" />
        {reference && (
          <g data-reference>
            <line x1={pad.l} x2={W - pad.r} y1={Y(reference.y)} y2={Y(reference.y)} className="reference" />
            <text x={W - pad.r} y={Y(reference.y) - 5} textAnchor="end" className="tick reference-text">
              {reference.text}
            </text>
          </g>
        )}
        {placed.map(({ m, i, x, row }) => (
          <g key={`${m.x}${m.text}`} className={m.tone ? `marker-${m.tone}` : undefined}>
            <line x1={X(i)} x2={X(i)} y1={pad.t} y2={Y(0)} className="marker" />
            {row >= 0 && (
              <text x={x} y={pad.t + 2 + row * 13} className="tick">
                {m.text}
              </text>
            )}
          </g>
        ))}
        {days.map(({ d, i }) => (
          <text key={i} x={X(i)} y={height - 6} textAnchor={i === 0 ? 'start' : 'middle'} className="tick">
            {label(d.x)}
          </text>
        ))}
        {hover !== null && (
          <g>
            <line x1={X(hover)} x2={X(hover)} y1={pad.t} y2={Y(0)} className="cross" />
            <circle cx={X(hover)} cy={Y(data[hover].y)} r={4.5} fill={BLUE} stroke="#fff" strokeWidth={2} />
          </g>
        )}
      </svg>
      {hover !== null && (
        <Tip x={Math.min(100 - 7000 / W, Math.max(7000 / W, (X(hover) / W) * 100))} y={0}>
          <b>{format(data[hover].y)}</b>
          <span>{label(data[hover].x)}</span>
          {tipMarks.map((m) => (
            <span key={m.text}>{m.text}</span>
          ))}
        </Tip>
      )}
    </div>
  );
}

/**
 * The balance per day as a thin line and its average over a month as the line to read: the past
 * solid, the days ahead dashed. One scale, a legend for the two lines, and both values in the tooltip.
 */
export function TrendLine({
  data,
  format,
  label,
  tick,
  height = 240,
}: {
  data: { x: string; y: number; avg: number | null; ahead: boolean }[];
  format: (v: number) => string;
  label: (x: string) => string;
  tick: (x: string) => string;
  height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const { ref: box, width: W } = useWidth();
  const n = data.length;
  const ys = data.flatMap((d) => (d.avg == null ? [d.y] : [d.y, d.avg]));
  const marks = ticks(Math.min(0, ...ys), Math.max(1, ...ys));
  const lo = Math.min(0, ...ys, marks[0]),
    hi = Math.max(1, ...ys, marks[marks.length - 1]);
  const compact = Math.max(Math.abs(lo), Math.abs(hi)) >= 1_000_000;
  const pad = { l: compact ? 44 : 54, r: 10, t: 18, b: 24 };
  const X = (i: number) => pad.l + (i / Math.max(1, n - 1)) * (W - pad.l - pad.r);
  const Y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (height - pad.t - pad.b);
  const path = (pts: [number, number][]) =>
    pts.map(([i, v], k) => `${k ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
  const now = Math.max(0, data.findIndex((d) => d.ahead) - 1);
  const split = data.some((d) => d.ahead) ? now : n - 1;
  const pts = (pick: (d: (typeof data)[number]) => number | null, from: number, to: number) =>
    data
      .map((d, i) => [i, pick(d)] as [number, number | null])
      .filter(([i, v]) => i >= from && i <= to && v != null) as [number, number][];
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
      const by = (e.shiftKey ? 7 : 1) * (e.key === 'ArrowRight' ? 1 : -1);
      setHover((h) => Math.max(0, Math.min(n - 1, (h ?? split) + by)));
    }
    if (e.key === 'Escape') setHover(null);
  };
  // A label at the first day of a month, as many as fit.
  const starts = data.map((d, i) => ({ d, i })).filter(({ d }) => d.x.endsWith('-01'));
  const every = Math.max(1, Math.ceil(starts.length / Math.max(2, Math.floor((W - pad.l) / 64))));
  const h = hover !== null ? data[hover] : null;
  return (
    <div className="chart" ref={box}>
      <div className="legend">
        <span>
          <i className="k-strong" />
          {t('Average over a month')}
        </span>
        <span>
          <i className="k-thin" />
          {t('Balance per day')}
        </span>
        {split < n - 1 && (
          <span>
            <i className="k-dash" />
            {t('Expected')}
          </span>
        )}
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
          'Balance per day and its average over a month, past and expected. Use the arrow keys to read a day.',
        )}
      >
        <ValueAxis marks={marks} Y={Y} x1={pad.l} x2={W - pad.r} compact={compact} />
        <path d={path(pts((d) => d.y, 0, split))} fill="none" className="thin" strokeWidth={1} strokeLinejoin="round" />
        {split < n - 1 && (
          <path
            d={path(pts((d) => d.y, split, n - 1))}
            fill="none"
            className="thin"
            strokeWidth={1}
            strokeDasharray="3 3"
            strokeLinejoin="round"
          />
        )}
        <path
          d={path(pts((d) => d.avg, 0, split))}
          fill="none"
          stroke={BLUE}
          strokeWidth={2.5}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {split < n - 1 && (
          <path
            d={path(pts((d) => d.avg, split, n - 1))}
            fill="none"
            stroke={BLUE}
            strokeWidth={2.5}
            strokeDasharray="6 5"
            strokeLinejoin="round"
          />
        )}
        {split < n - 1 && (
          <g>
            <line x1={X(split)} x2={X(split)} y1={pad.t - 6} y2={height - pad.b} className="marker" />
            <text x={X(split) - 5} y={pad.t - 6} textAnchor="end" className="tick">
              {t('Today')}
            </text>
          </g>
        )}
        {starts
          .filter((_, k) => (starts.length - 1 - k) % every === 0)
          .map(({ d, i }) => (
            <text key={i} x={X(i)} y={height - 7} textAnchor="middle" className="tick">
              {tick(d.x)}
            </text>
          ))}
        {h && hover !== null && (
          <g>
            <line x1={X(hover)} x2={X(hover)} y1={pad.t} y2={height - pad.b} className="cross" />
            <circle cx={X(hover)} cy={Y(h.y)} r={3.5} className="thin-dot" strokeWidth={2} />
            {h.avg != null && <circle cx={X(hover)} cy={Y(h.avg)} r={4.5} fill={BLUE} strokeWidth={2} />}
          </g>
        )}
      </svg>
      {h && hover !== null && (
        <Tip x={Math.min(100 - 10000 / W, Math.max(10000 / W, (X(hover) / W) * 100))} y={22}>
          <span>{h.ahead ? t('{date} · expected', { date: label(h.x) }) : label(h.x)}</span>
          <b>
            {rich('{amount} <small>average over a month</small>', {
              amount: h.avg != null ? format(h.avg) : '—',
              small: (text) => <small>{text}</small>,
            })}
          </b>
          <span>{t('{amount} on the day', { amount: format(h.y) })}</span>
        </Tip>
      )}
    </div>
  );
}

/** Ranked horizontal bars with the value written out; the row can be clicked to drill down. */
export function Ranked({
  rows,
  format,
  onPick,
}: {
  rows: { id: string; name: string; value: number; note?: React.ReactNode; pick?: boolean }[];
  format: (v: number) => string;
  onPick?: (id: string) => void;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="muted">{t('Nothing in this period.')}</p>;
  return (
    <div className="ranked">
      {rows.map((r) => (
        <button
          key={r.id}
          className="rank"
          disabled={!r.pick}
          onClick={() => r.pick && onPick?.(r.id)}
          title={r.pick ? t('Show what is behind this') : undefined}
        >
          <span className="rank-name">
            {r.name}
            {r.pick && <i> ›</i>}
          </span>
          <span className="rank-track">
            <span className="rank-bar" style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
          <span className="rank-value">{format(r.value)}</span>
          <span className="rank-note">{r.note}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * History as a line, the forecast as a dashed line inside its likely range. One measure, one hue:
 * the range is the same hue, lighter. `now` marks the running month (not complete yet).
 */
export function Band({
  history,
  forecast,
  now,
  format,
  label,
  tick = label,
  unit = 'months',
  height = 240,
}: {
  history: { x: string; y: number }[];
  forecast: { x: string; y: number; low: number; high: number }[];
  now?: { x: string; y: number };
  format: (v: number) => string;
  label: (x: string) => string;
  tick?: (x: string) => string;
  unit?: string;
  height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const { ref: box, width: W } = useWidth();
  const n = history.length + forecast.length;
  const marks = ticks(0, Math.max(1, ...history.map((d) => d.y), ...forecast.map((d) => d.high), now?.y ?? 0), 4, true);
  const hi = marks[marks.length - 1];
  const compact = hi >= 1_000_000;
  const pad = { l: compact ? 44 : 54, r: 8, t: 16, b: 24 };
  const X = (i: number) => pad.l + (i / Math.max(1, n - 1)) * (W - pad.l - pad.r);
  const Y = (v: number) => pad.t + (1 - v / hi) * (height - pad.t - pad.b);
  const line = (pts: [number, number][]) =>
    pts.map(([i, v], k) => `${k ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
  const h0 = history.length;
  const past = line(history.map((d, i) => [i, d.y]));
  // The forecast starts where history ends, so the two lines meet.
  const lead: [number, number][] = h0 ? [[h0 - 1, history[h0 - 1].y]] : [];
  const ahead = line([...lead, ...forecast.map((d, i) => [h0 + i, d.y] as [number, number])]);
  const area = forecast.length
    ? `${line([...lead, ...forecast.map((d, i) => [h0 + i, d.high] as [number, number])])} ${[...forecast]
        .reverse()
        .map((d, i) => `L${X(h0 + forecast.length - 1 - i).toFixed(1)},${Y(d.low).toFixed(1)}`)
        .join(' ')}${h0 ? ` L${X(h0 - 1).toFixed(1)},${Y(history[h0 - 1].y).toFixed(1)}` : ''} Z`
    : '';
  const move = (e: React.MouseEvent) => {
    const rect = ref.current!.getBoundingClientRect();
    const i = Math.round(
      (((e.clientX - rect.left) / rect.width) * W - pad.l) / ((W - pad.l - pad.r) / Math.max(1, n - 1)),
    );
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  const xs = [...history.map((d) => d.x), ...forecast.map((d) => d.x)];
  const labels = xs
    .map((x, i) => ({ x, i }))
    .filter(({ i }) => i % Math.ceil(n / Math.max(2, Math.floor((W - pad.l) / 80))) === 0);
  const f = hover !== null && hover >= h0 ? forecast[hover - h0] : null;
  const isNow = f && now && f.x === now.x;
  const weeks = unit === 'weeks';
  return (
    <div className="chart" ref={box}>
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${height}`}
        onMouseMove={move}
        onMouseLeave={() => setHover(null)}
        role="img"
        aria-label={t('Past months and the forecast with its likely range')}
      >
        <ValueAxis marks={marks} Y={Y} x1={pad.l} x2={W - pad.r} compact={compact} />
        {area && <path d={area} fill={BLUE} opacity={0.18} className="flat" />}
        {h0 > 0 && <path d={past} fill="none" stroke={BLUE} strokeWidth={2} strokeLinejoin="round" />}
        {forecast.length > 0 && (
          <path d={ahead} fill="none" stroke={BLUE} strokeWidth={2} strokeDasharray="5 5" strokeLinejoin="round" />
        )}
        {forecast.length > 0 && <line x1={X(h0 - 0.5)} x2={X(h0 - 0.5)} y1={pad.t} y2={Y(0)} className="marker" />}
        {forecast.length > 0 && h0 > 0 && (
          <text x={Math.min(X(h0 - 0.5) + 5, W - 60)} y={pad.t + 2} className="tick">
            {t('Forecast')}
          </text>
        )}
        {now && forecast.some((d) => d.x === now.x) && (
          <circle
            cx={X(h0 + forecast.findIndex((d) => d.x === now.x))}
            cy={Y(now.y)}
            r={5}
            fill={BLUE}
            stroke="#fff"
            strokeWidth={2}
          />
        )}
        {labels.map(({ x, i }) => (
          <text
            key={i}
            x={X(i)}
            y={height - 6}
            textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}
            className="tick"
          >
            {tick(x)}
          </text>
        ))}
        {hover !== null && (
          <g>
            <line x1={X(hover)} x2={X(hover)} y1={pad.t} y2={Y(0)} className="cross" />
            <circle
              cx={X(hover)}
              cy={Y(f ? f.y : history[hover].y)}
              r={4.5}
              fill={BLUE}
              stroke="#fff"
              strokeWidth={2}
            />
          </g>
        )}
      </svg>
      {hover !== null && (
        <Tip x={Math.min(88, Math.max(12, (X(hover) / W) * 100))} y={0}>
          {f ? (
            <>
              <b>{t('About {amount}', { amount: format(f.y) })}</b>
              <span>
                {isNow
                  ? t('{period} · likely {low} to {high} · so far {now}', {
                      period: label(f.x),
                      low: format(f.low),
                      high: format(f.high),
                      now: format(now!.y),
                    })
                  : t('{period} · likely {low} to {high}', {
                      period: label(f.x),
                      low: format(f.low),
                      high: format(f.high),
                    })}
              </span>
            </>
          ) : (
            <>
              <b>{format(history[hover].y)}</b>
              <span>{label(history[hover].x)}</span>
            </>
          )}
        </Tip>
      )}
      <div className="legend">
        <span>
          <i className="key line" />
          {weeks ? t('Past weeks') : t('Past months')}
        </span>
        <span>
          <i className="key dash" />
          {t('Expected')}
        </span>
        <span>
          <i className="key range" />
          {weeks ? t('Likely range (about 8 in 10 weeks)') : t('Likely range (about 8 in 10 months)')}
        </span>
        {now && (
          <span>
            <i className="key dot" />
            {t('This month so far')}
          </span>
        )}
      </div>
    </div>
  );
}
