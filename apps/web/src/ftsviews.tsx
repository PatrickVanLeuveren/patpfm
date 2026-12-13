import { useEffect, useRef, useState, type ReactNode } from 'react';
import { day, dayLong, iso, money, money0 } from './api';

/**
 * A few views of the same thing side by side: swipe sideways, or use the dots or the arrow keys
 * on them. Only the view in sight can be reached with the keyboard. The choice is remembered.
 */
export function Swipe({ id, label, views }: { id: string; label: string; views: { key: string; name: string; body: ReactNode }[] }) {
  const box = useRef<HTMLDivElement>(null);
  const key = `pfm.view.${id}`;
  const [at, setAt] = useState(() => Math.max(0, views.findIndex((v) => v.key === localStorage.getItem(key))));
  const go = (i: number, smooth = true) => {
    const n = Math.max(0, Math.min(views.length - 1, i)), el = box.current;
    if (el) el.scrollTo({ left: n * el.clientWidth, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
    setAt(n); localStorage.setItem(key, views[n].key);
  };
  useEffect(() => { if (at) go(at, false); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // The box is as high as the view in sight, also when that view grows or shrinks.
  const [height, setHeight] = useState<number>();
  useEffect(() => {
    const pane = box.current?.children[at] as HTMLElement | undefined;
    if (!pane) return;
    const fit = () => setHeight(pane.offsetHeight);
    fit();
    const ro = new ResizeObserver(fit); ro.observe(pane);
    return () => ro.disconnect();
  }, [at]);
  const nav = useRef<HTMLDivElement>(null);
  const key2 = (to: number) => { go(to); (nav.current?.children[Math.max(0, Math.min(views.length - 1, to))] as HTMLElement | undefined)?.focus(); };
  const onScroll = () => {
    const el = box.current; if (!el) return;
    const n = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
    if (n !== at && n >= 0 && n < views.length) { setAt(n); localStorage.setItem(key, views[n].key); }
  };
  return (
    <div className="swipe" data-swipe={id}>
      <div className="swipe-track" ref={box} onScroll={onScroll} style={{ height }}>
        {views.map((v, i) => <div key={v.key} className="swipe-pane" id={`${id}-${v.key}`} role="tabpanel" aria-label={v.name} inert={i !== at} data-view={v.key}>{v.body}</div>)}
      </div>
      <div className="swipe-nav" role="tablist" aria-label={label} ref={nav}
        onKeyDown={(e) => { if (e.key === 'ArrowRight') { key2(at + 1); e.preventDefault(); } if (e.key === 'ArrowLeft') { key2(at - 1); e.preventDefault(); } }}>
        {views.map((v, i) => <button key={v.key} role="tab" aria-selected={i === at} aria-controls={`${id}-${v.key}`} tabIndex={i === at ? 0 : -1} className={i === at ? 'on' : ''} onClick={() => go(i)}><i aria-hidden="true" />{v.name}</button>)}
      </div>
    </div>
  );
}

/**
 * Free to spend as steps: every line starts where the one before ended, so you see what is there,
 * what comes on top and what each thing takes away until free to spend is left.
 */
export function Steps({ lines, result }: { lines: [string, number][]; result: number }) {
  let run = 0;
  const rows = lines.filter(([, v]) => v !== 0).map(([name, v]) => { const from = run; run += v; return { name, v, lo: Math.min(from, run), hi: Math.max(from, run) }; });
  const lo = Math.min(0, result, ...rows.map((r) => r.lo)), hi = Math.max(1, ...rows.map((r) => r.hi));
  const pos = (v: number) => ((v - lo) / (hi - lo)) * 100;
  const bar = (a: number, b: number) => ({ left: `${pos(a)}%`, width: `${Math.max(0.8, pos(b) - pos(a))}%` });
  return (
    <div className="fts-steps" role="list" aria-label="Free to spend, step by step">
      {rows.map((r) => (
        <div className="step-row" role="listitem" key={r.name}>
          <div className="step-head"><span>{r.name}</span><b className="num">{r.v < 0 ? '− ' : '+ '}{money(Math.abs(r.v))}</b></div>
          <div className="step-track"><i className={r.v < 0 ? 'minus' : 'plus'} style={bar(r.lo, r.hi)} />{lo < 0 && <u style={{ left: `${pos(0)}%` }} />}</div>
        </div>
      ))}
      <div className="step-row total" role="listitem">
        <div className="step-head"><span>Free to spend</span><b className="num">{money(result)}</b></div>
        <div className="step-track"><i className={result < 0 ? 'short' : 'left'} style={bar(Math.min(0, result), Math.max(0, result))} />{lo < 0 && <u style={{ left: `${pos(0)}%` }} />}</div>
      </div>
      <p className="fts-steps-key small"><span><i className="plus" />there or coming in</span><span><i className="minus" />taken off</span><span><i className={result < 0 ? 'short' : 'left'} />{result < 0 ? 'what you are short' : 'left for you'}</span></p>
    </div>
  );
}

export interface BillDay { date: string; total: number; items: { name: string; amount: number }[] }
const payments = (n: number) => `${n} ${n === 1 ? 'payment' : 'payments'}`;

/**
 * Free to spend over the days that are left: per day, per week, and the days until the next income.
 * The days on which bills go out carry a dot; choose one to see what goes out.
 */
export function PerDay({ today, f, bills = [] }: { today: string; f: any; bills?: BillDay[] }) {
  const days = Array.from({ length: Math.max(0, f.daysLeft) }, (_, i) => { const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + i); return { date: iso(d), dow: d.getUTCDay() }; });
  const short = f.amount <= 0;
  const billOn = new Map(bills.map((b) => [b.date, b]));
  const [picked, setPicked] = useState<string | null>(null);
  const open = picked ? billOn.get(picked) : undefined;
  const total = bills.reduce((s, b) => s + b.total, 0);
  const label = `${f.daysLeft} days from today until your next income on ${day(f.periodEnd)}${bills.length ? `. Bills go out on ${bills.length === 1 ? '1 day' : `${bills.length} days`}: ${bills.map((b) => day(b.date)).join(', ')}` : ''}`;
  return (
    <div className="perday">
      <div className="perday-figs">
        <div><b className="num">{short ? money0(0) : money(f.perDay)}</b><span>a day</span></div>
        <div><b className="num">{short ? money0(0) : money0(Math.min(f.amount, f.perDay * 7))}</b><span>{f.daysLeft >= 7 ? 'a week' : `for these ${f.daysLeft} days`}</span></div>
        <div><b className="num">{f.daysLeft}</b><span>{f.daysLeft === 1 ? 'day' : 'days'} to go</span></div>
      </div>
      <div className="perday-strip" role="group" aria-label={label}>
        {days.map((d, i) => {
          const cls = `${i === 0 ? 'today' : ''} ${d.dow === 0 || d.dow === 6 ? 'weekend' : ''}`;
          const inner = <><small>{'SMTWTFS'[d.dow]}</small>{Number(d.date.slice(8))}</>;
          const b = billOn.get(d.date);
          if (!b) return <span key={d.date} className={cls} aria-hidden="true" title={`${dayLong(d.date)}${short ? '' : `: ${money(f.perDay)}`}`}>{inner}</span>;
          return <button key={d.date} type="button" className={`${cls} bill`} data-bill-day={d.date} aria-pressed={picked === d.date}
            aria-label={`${dayLong(d.date)}: ${payments(b.items.length)} go out, ${money(b.total)}`} title={`${dayLong(d.date)}: ${b.items.map((x) => x.name).join(', ')} (${money(b.total)})`}
            onClick={() => setPicked(picked === d.date ? null : d.date)}>{inner}</button>;
        })}
        <span className="payday" aria-hidden="true" title={`Next income: ${dayLong(f.periodEnd)}`}><small>in</small>💰</span>
      </div>
      {bills.length > 0 && (
        <p className="small perday-bills" aria-live="polite" data-bills-open={open?.date ?? ''}>
          {open
            ? <><b>{dayLong(open.date)}</b>: {open.items.map((x, i) => <span key={i}>{i > 0 && ' · '}{x.name} {money(x.amount)}</span>)}</>
            : <><i className="dot" aria-hidden="true" /> Bills go out on {bills.length === 1 ? '1 day' : `${bills.length} days`}, {money(total)} in all. Tap a day to see them.</>}
        </p>
      )}
      <p className="small perday-note">{short
        ? <>You are {money(-f.amount)} short until {day(f.periodEnd)}. Every day you spend less than usual brings that down.</>
        : <>Bills, your usual everyday spending of {money0(f.breakdown.dayToDayPerDay)} a day and what you set aside are already taken off. Spend less than {money(f.perDay)} extra on a day and the rest moves to the days after.</>}</p>
    </div>
  );
}
