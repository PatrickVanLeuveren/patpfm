import { useRef, useState } from 'react';

const BLUE = 'currentColor'; // marks take the theme's single chart hue from CSS

function Tip({ x, y, children }: { x: number; y: number; children: React.ReactNode }) {
  return <div className="tip" style={{ left: x, top: y }}>{children}</div>;
}

/** Vertical bars for a short time series. One measure, one hue; the last bar can be marked as partial. */
export function Bars({ data, format, height = 180, partialLast }: { data: { label: string; value: number; title?: string }[]; format: (v: number) => string; height?: number; partialLast?: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640, pad = { l: 8, r: 8, t: 12, b: 22 };
  const max = Math.max(1, ...data.map((d) => d.value));
  const step = (W - pad.l - pad.r) / data.length;
  const bw = Math.min(28, step - 2);
  const h = (v: number) => (v / max) * (height - pad.t - pad.b);
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label="Bar chart">
        {[0.5, 1].map((f) => <line key={f} x1={pad.l} x2={W - pad.r} y1={height - pad.b - h(max * f)} y2={height - pad.b - h(max * f)} className="grid" />)}
        <line x1={pad.l} x2={W - pad.r} y1={height - pad.b} y2={height - pad.b} className="axis" />
        {data.map((d, i) => {
          const x = pad.l + i * step + (step - bw) / 2, bh = Math.max(d.value ? 2 : 0, h(d.value)), y = height - pad.b - bh;
          const r = Math.min(4, bh);
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={pad.l + i * step} y={0} width={step} height={height} fill="transparent" />
              <path d={`M${x},${y + bh} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${y + bh} Z`}
                fill={BLUE} opacity={hover === null || hover === i ? (partialLast && i === data.length - 1 ? 0.45 : 1) : 0.35} />
              <text x={pad.l + i * step + step / 2} y={height - 6} textAnchor="middle" className="tick">{d.label}</text>
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <Tip x={((pad.l + hover * step + step / 2) / W) * 100} y={0}>
          <b>{format(data[hover].value)}</b><span>{data[hover].title ?? data[hover].label}</span>
        </Tip>
      )}
      <div className="chart-note">Scale: 0 to {format(max)}{partialLast ? ' · last bar is the month so far' : ''}</div>
    </div>
  );
}

/** Line with a crosshair. Used for the projected balance; a zero line appears when the balance dips below it. */
export function Line({ data, format, label, markers = [], height = 220 }: { data: { x: string; y: number }[]; format: (v: number) => string; label: (x: string) => string; markers?: { x: string; text: string }[]; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const W = 640, pad = { l: 8, r: 8, t: 16, b: 22 };
  const ys = data.map((d) => d.y);
  const lo = Math.min(0, ...ys), hi = Math.max(...ys, 1);
  const X = (i: number) => pad.l + (i / Math.max(1, data.length - 1)) * (W - pad.l - pad.r);
  const Y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (height - pad.t - pad.b);
  const path = data.map((d, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(d.y).toFixed(1)}`).join(' ');
  const move = (e: React.MouseEvent) => {
    const box = ref.current!.getBoundingClientRect();
    const i = Math.round((((e.clientX - box.left) / box.width) * W - pad.l) / ((W - pad.l - pad.r) / Math.max(1, data.length - 1)));
    setHover(Math.max(0, Math.min(data.length - 1, i)));
  };
  const ticks = data.map((d, i) => ({ d, i })).filter(({ i }) => i % Math.ceil(data.length / 6) === 0);
  return (
    <div className="chart">
      <svg ref={ref} viewBox={`0 0 ${W} ${height}`} onMouseMove={move} onMouseLeave={() => setHover(null)} role="img" aria-label="Line chart">
        <line x1={pad.l} x2={W - pad.r} y1={Y(hi)} y2={Y(hi)} className="grid" />
        <line x1={pad.l} x2={W - pad.r} y1={Y(0)} y2={Y(0)} className="axis" />
        <path d={`${path} L${X(data.length - 1)},${Y(0)} L${X(0)},${Y(0)} Z`} fill={BLUE} opacity={0.08} />
        <path d={path} fill="none" stroke={BLUE} strokeWidth={2} strokeLinejoin="round" />
        {markers.map((m) => {
          const i = data.findIndex((d) => d.x === m.x);
          return i < 0 ? null : <g key={m.x}><line x1={X(i)} x2={X(i)} y1={pad.t} y2={Y(0)} className="marker" /><text x={Math.min(X(i) + 4, W - 70)} y={pad.t + 2} className="tick">{m.text}</text></g>;
        })}
        {ticks.map(({ d, i }) => <text key={i} x={X(i)} y={height - 6} textAnchor={i === 0 ? 'start' : 'middle'} className="tick">{label(d.x)}</text>)}
        {hover !== null && <g><line x1={X(hover)} x2={X(hover)} y1={pad.t} y2={Y(0)} className="cross" /><circle cx={X(hover)} cy={Y(data[hover].y)} r={4.5} fill={BLUE} stroke="#fff" strokeWidth={2} /></g>}
      </svg>
      {hover !== null && <Tip x={(X(hover) / W) * 100} y={0}><b>{format(data[hover].y)}</b><span>{label(data[hover].x)}</span></Tip>}
      <div className="chart-note">Scale: {format(lo)} to {format(hi)}</div>
    </div>
  );
}

/** Ranked horizontal bars with the value written out; the row can be clicked to drill down. */
export function Ranked({ rows, format, onPick }: { rows: { id: string; name: string; value: number; note?: React.ReactNode; pick?: boolean }[]; format: (v: number) => string; onPick?: (id: string) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="muted">Nothing in this period.</p>;
  return (
    <div className="ranked">
      {rows.map((r) => (
        <button key={r.id} className="rank" disabled={!r.pick} onClick={() => r.pick && onPick?.(r.id)} title={r.pick ? 'Show what is behind this' : undefined}>
          <span className="rank-name">{r.name}{r.pick && <i> ›</i>}</span>
          <span className="rank-track"><span className="rank-bar" style={{ width: `${(r.value / max) * 100}%` }} /></span>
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
export function Band({ history, forecast, now, format, label, tick = label, unit = 'months', height = 240 }: {
  history: { x: string; y: number }[]; forecast: { x: string; y: number; low: number; high: number }[]; now?: { x: string; y: number };
  format: (v: number) => string; label: (x: string) => string; tick?: (x: string) => string; unit?: string; height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const W = 640, pad = { l: 8, r: 8, t: 16, b: 22 };
  const n = history.length + forecast.length;
  const hi = Math.max(1, ...history.map((d) => d.y), ...forecast.map((d) => d.high), now?.y ?? 0);
  const X = (i: number) => pad.l + (i / Math.max(1, n - 1)) * (W - pad.l - pad.r);
  const Y = (v: number) => pad.t + (1 - v / hi) * (height - pad.t - pad.b);
  const line = (pts: [number, number][]) => pts.map(([i, v], k) => `${k ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
  const h0 = history.length;
  const past = line(history.map((d, i) => [i, d.y]));
  // The forecast starts where history ends, so the two lines meet.
  const lead: [number, number][] = h0 ? [[h0 - 1, history[h0 - 1].y]] : [];
  const ahead = line([...lead, ...forecast.map((d, i) => [h0 + i, d.y] as [number, number])]);
  const area = forecast.length
    ? `${line([...lead, ...forecast.map((d, i) => [h0 + i, d.high] as [number, number])])} ${[...forecast].reverse().map((d, i) => `L${X(h0 + forecast.length - 1 - i).toFixed(1)},${Y(d.low).toFixed(1)}`).join(' ')}${h0 ? ` L${X(h0 - 1).toFixed(1)},${Y(history[h0 - 1].y).toFixed(1)}` : ''} Z`
    : '';
  const move = (e: React.MouseEvent) => {
    const box = ref.current!.getBoundingClientRect();
    const i = Math.round((((e.clientX - box.left) / box.width) * W - pad.l) / ((W - pad.l - pad.r) / Math.max(1, n - 1)));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  const xs = [...history.map((d) => d.x), ...forecast.map((d) => d.x)];
  const ticks = xs.map((x, i) => ({ x, i })).filter(({ i }) => i % Math.ceil(n / 7) === 0);
  const f = hover !== null && hover >= h0 ? forecast[hover - h0] : null;
  const isNow = f && now && f.x === now.x;
  return (
    <div className="chart">
      <svg ref={ref} viewBox={`0 0 ${W} ${height}`} onMouseMove={move} onMouseLeave={() => setHover(null)} role="img" aria-label="Past months and the forecast with its likely range">
        <line x1={pad.l} x2={W - pad.r} y1={Y(hi)} y2={Y(hi)} className="grid" />
        <line x1={pad.l} x2={W - pad.r} y1={Y(hi / 2)} y2={Y(hi / 2)} className="grid" />
        <line x1={pad.l} x2={W - pad.r} y1={Y(0)} y2={Y(0)} className="axis" />
        {area && <path d={area} fill={BLUE} opacity={0.18} className="flat" />}
        {h0 > 0 && <path d={past} fill="none" stroke={BLUE} strokeWidth={2} strokeLinejoin="round" />}
        {forecast.length > 0 && <path d={ahead} fill="none" stroke={BLUE} strokeWidth={2} strokeDasharray="5 5" strokeLinejoin="round" />}
        {forecast.length > 0 && <line x1={X(h0 - 0.5)} x2={X(h0 - 0.5)} y1={pad.t} y2={Y(0)} className="marker" />}
        {forecast.length > 0 && h0 > 0 && <text x={Math.min(X(h0 - 0.5) + 5, W - 60)} y={pad.t + 2} className="tick">Forecast</text>}
        {now && forecast.some((d) => d.x === now.x) && <circle cx={X(h0 + forecast.findIndex((d) => d.x === now.x))} cy={Y(now.y)} r={5} fill={BLUE} stroke="#fff" strokeWidth={2} />}
        {ticks.map(({ x, i }) => <text key={i} x={X(i)} y={height - 6} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} className="tick">{tick(x)}</text>)}
        {hover !== null && <g><line x1={X(hover)} x2={X(hover)} y1={pad.t} y2={Y(0)} className="cross" /><circle cx={X(hover)} cy={Y(f ? f.y : history[hover].y)} r={4.5} fill={BLUE} stroke="#fff" strokeWidth={2} /></g>}
      </svg>
      {hover !== null && (
        <Tip x={Math.min(88, Math.max(12, (X(hover) / W) * 100))} y={0}>
          {f ? <><b>About {format(f.y)}</b><span>{label(f.x)} · likely {format(f.low)} to {format(f.high)}{isNow ? ` · so far ${format(now!.y)}` : ''}</span></>
            : <><b>{format(history[hover].y)}</b><span>{label(history[hover].x)}</span></>}
        </Tip>
      )}
      <div className="legend">
        <span><i className="key line" />Past {unit}</span><span><i className="key dash" />Expected</span><span><i className="key range" />Likely range (about 8 in 10 {unit})</span>
        {now && <span><i className="key dot" />This month so far</span>}
      </div>
      <div className="chart-note">Scale: 0 to {format(hi)}</div>
    </div>
  );
}
