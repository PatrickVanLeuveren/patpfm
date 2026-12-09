import { useEffect, useState } from 'react';
import { api } from './api';
import { useData } from './main';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
const BLANK = { name: '', trigger: { type: 'schedule', every: 'day' } as any, condition: null as any, message: { title: '', body: '' }, firingMode: 'edge', cooldownDays: 1 };

function when(r: any, events: Record<string, string>) {
  const t = r.trigger;
  if (t.type === 'event') return events[t.event] ?? t.event;
  return t.every === 'day' ? 'Every day' : t.every === 'week' ? `Every ${DAYS[t.weekday - 1]}` : `Day ${t.dayOfMonth} of each month`;
}

function RuleForm({ id }: { id: string }) {
  const isNew = id === 'new';
  const options = useData<any>('/nudge-rules/options');
  const calcs = useData<any>('/calculations/catalog');
  const [rule, setRule] = useState<any>(isNew ? BLANK : null);
  const [test, setTest] = useState<any>(null);
  const [message, setMessage] = useState('');
  useEffect(() => { if (!isNew) api(`/nudge-rules/${id}`).then(setRule).catch((e) => setMessage(e.message)); }, [id]);

  const body = rule && { name: rule.name, trigger: rule.trigger, condition: rule.condition, message: rule.message, firingMode: rule.firingMode, cooldownDays: Number(rule.cooldownDays) };
  const key = JSON.stringify(body);
  // Live check against today's numbers: would it fire now, and what would it say?
  useEffect(() => {
    if (!rule) return;
    if (!rule.message.title.trim()) return setTest({ empty: true });
    const t = setTimeout(() => api('/nudge-rules/test', { method: 'POST', body: { ...body, name: body.name || 'x', message: { ...body.message, title: body.message.title || ' ' } } }).then(setTest).catch((e) => setTest({ error: e.message })), 250);
    return () => clearTimeout(t);
  }, [key]);

  if (!rule || !options.data || !calcs.data) return <p className={message ? 'error' : 'muted'}>{message || 'Loading…'}</p>;
  const set = (patch: any) => { setRule({ ...rule, ...patch }); setMessage(''); };
  const calc = calcs.data.calculations.find((c: any) => c.id === rule.condition?.calculation);
  const unit = calc?.type === 'money' ? '€' : calc?.type === 'percentage' ? '%' : '';
  const pickCalc = (cid: string) => {
    if (!cid) return set({ condition: null });
    const c = calcs.data.calculations.find((x: any) => x.id === cid);
    set({ condition: c.type === 'boolean' ? { calculation: cid } : { calculation: cid, op: rule.condition?.op ?? 'lt', value: rule.condition?.value ?? 0 } });
  };
  const trig = rule.trigger.type === 'event' ? rule.trigger.event : rule.trigger.every;
  const pickTrigger = (v: string) => set({ trigger: v in options.data.events ? { type: 'event', event: v } : { type: 'schedule', every: v, ...(v === 'week' ? { weekday: 1 } : v === 'month' ? { dayOfMonth: 1 } : {}) } });
  const save = () => (isNew ? api('/nudge-rules', { method: 'POST', body }) : api(`/nudge-rules/${id}`, { method: 'PUT', body }))
    .then(() => (location.hash = 'nudges/rules')).catch((e) => setMessage(e.message));
  const del = () => confirm(`Delete "${rule.name}"?`) && api(`/nudge-rules/${id}`, { method: 'DELETE' }).then(() => (location.hash = 'nudges/rules'));
  const insert = (p: string) => set({ message: { ...rule.message, body: `${rule.message.body}{{${p}}}` } });

  return (
    <>
      <div className="page-head"><div><a href="#nudges/rules">‹ Rules</a><h1>{isNew ? 'New nudge rule' : 'Edit rule'}</h1></div></div>
      <div className="grid2">
        <section className="card rule-form">
          <label>Name<input value={rule.name} placeholder="e.g. Eating out is getting pricey" onChange={(e) => set({ name: e.target.value })} /></label>

          <h3><span className="step">1</span> When</h3>
          <div className="row">
            <select value={trig} onChange={(e) => pickTrigger(e.target.value)}>
              <optgroup label="When something happens">{Object.entries(options.data.events).map(([k, v]) => <option key={k} value={k}>{v as string}</option>)}</optgroup>
              <optgroup label="On a schedule"><option value="day">Every day</option><option value="week">Every week</option><option value="month">Every month</option></optgroup>
            </select>
            {rule.trigger.every === 'week' && <select value={rule.trigger.weekday} onChange={(e) => set({ trigger: { ...rule.trigger, weekday: Number(e.target.value) } })}>{DAYS.map((d, i) => <option key={d} value={i + 1}>on {d}</option>)}</select>}
            {rule.trigger.every === 'month' && <label className="inline">on day<input type="number" min={1} max={28} value={rule.trigger.dayOfMonth} onChange={(e) => set({ trigger: { ...rule.trigger, dayOfMonth: Number(e.target.value) } })} /></label>}
          </div>

          <h3><span className="step">2</span> If</h3>
          <div className="row">
            <select value={rule.condition?.calculation ?? ''} onChange={(e) => pickCalc(e.target.value)}>
              <option value="">Always (no condition)</option>
              {calcs.data.calculations.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            {rule.condition && calc?.type !== 'boolean' && (
              <>
                <select value={rule.condition.op} onChange={(e) => set({ condition: { ...rule.condition, op: e.target.value } })}>{Object.entries(options.data.operators).map(([k, v]) => <option key={k} value={k}>{v as string}</option>)}</select>
                <label className="inline">{unit === '€' && '€'}<input type="number" step="any" value={rule.condition.value} onChange={(e) => set({ condition: { ...rule.condition, value: e.target.value === '' ? '' : Number(e.target.value) } })} />{unit === '%' && '%'}</label>
              </>
            )}
            {rule.condition && calc?.type === 'boolean' && <span className="muted">is true</span>}
          </div>
          <p className="muted small">Conditions use your calculations. Need a new number? <a href="#calculations/new">Build a calculation</a> first, then pick it here.</p>

          <h3><span className="step">3</span> Then tell me</h3>
          <label>Title<input value={rule.message.title} placeholder="Heads up: {{value}} left until payday" onChange={(e) => set({ message: { ...rule.message, title: e.target.value } })} /></label>
          <label>Text<textarea rows={3} value={rule.message.body} onChange={(e) => set({ message: { ...rule.message, body: e.target.value } })} /></label>
          <p className="small muted">Insert: {Object.entries(options.data.placeholders).map(([k, v]) => <button key={k} className="chip" title={v as string} onClick={() => insert(k)}>{`{{${k}}}`}</button>)}</p>

          <h3><span className="step">4</span> How often</h3>
          <div className="row">
            <select value={rule.firingMode} disabled={!rule.condition} onChange={(e) => set({ firingMode: e.target.value })}>
              <option value="edge">Only when it becomes true</option>
              <option value="level">Every time it is checked and true</option>
            </select>
            <label className="inline">then stay quiet for<input type="number" min={0} max={365} value={rule.cooldownDays} onChange={(e) => set({ cooldownDays: e.target.value })} />days</label>
          </div>

          <div className="row end">
            {message && <span className="error">{message}</span>}
            {!isNew && <button onClick={del}>Delete</button>}
            <button className="primary" disabled={!rule.name.trim() || !rule.message.title.trim()} onClick={save}>Save rule</button>
          </div>
        </section>

        <section className="card">
          <h2>Try it on today's numbers</h2>
          {!test ? <p className="muted">Checking…</p> : test.empty ? <p className="muted">Write a title and you'll see here whether the rule would send a nudge right now, and what it would say.</p> : test.error && !('outcome' in test) ? <p className="error">{test.error}</p> : (
            <>
              <p className={`verdict ${test.outcome ? 'yes' : 'no'}`}>{test.outcome ? '🔔 Would send a nudge right now' : '😴 Would stay quiet right now'}</p>
              {test.error && <p className="error">{test.error}</p>}
              {rule.condition && <p className="muted">{calc?.name} is <b>{test.valueText}</b> today.</p>}
              <div className="nudge preview"><span className="ava">🔔</span><div><b>{test.title || 'Your title'}</b><p>{test.body}</p></div></div>
              <p className="muted small">Missed-payment placeholders are filled with an example here.</p>
            </>
          )}
        </section>
      </div>
    </>
  );
}

function Rules() {
  const { data, error, reload } = useData<any[]>('/nudge-rules');
  const options = useData<any>('/nudge-rules/options');
  if (!data || !options.data) return <p className={error ? 'error' : 'muted'}>{error ?? 'Loading…'}</p>;
  const toggle = (r: any) => api(`/nudge-rules/${r.id}`, { method: 'PATCH', body: { enabled: !r.enabled } }).then(reload);
  return (
    <div className="calc-grid">
      {data.map((r) => (
        <div key={r.id} className={`card rule-card ${r.enabled ? '' : 'off'}`}>
          <div className="row between"><span className="chip">{when(r, options.data.events)}</span>
            <button className={`switch ${r.enabled ? 'on' : ''}`} role="switch" aria-checked={r.enabled} title={r.enabled ? 'Switch off' : 'Switch on'} onClick={() => toggle(r)}><i /></button></div>
          <a href={`#nudges/rule-${r.id}`}><h2>{r.name}</h2></a>
          <p className="muted small">{r.condition ? <>If <b>{r.calculation}</b> {r.condition.op ? `${options.data.operators[r.condition.op]} ${r.condition.value}` : 'is true'}</> : 'Always'} → “{r.message.title}”</p>
          <p className="muted small">{r.fired ? `Sent ${r.fired}× · last ${ago(r.lastFiredAt)}` : 'Not sent yet'}</p>
        </div>
      ))}
      {!data.length && <p className="muted">No rules yet. Make your first one.</p>}
    </div>
  );
}

export function NudgeList({ items, onDismiss }: { items: any[]; onDismiss?: (id: string) => void }) {
  return (
    <div className="nudges">
      {items.map((n) => (
        <div key={n.id} className={`nudge ${n.state === 'delivered' ? 'new' : ''}`}>
          <span className="ava">🔔</span>
          <div><b>{n.title}</b>{n.body && <p>{n.body}</p>}<span className="muted small">{ago(n.createdAt)} · rule: {n.reason.rule}</span></div>
          {onDismiss && <button className="block-x" title="Dismiss" onClick={() => onDismiss(n.id)}>×</button>}
        </div>
      ))}
    </div>
  );
}

function Inbox() {
  const { data, error, reload } = useData<any>('/nudges');
  // Opening the inbox marks everything as seen (the badge clears), but this view still shows what was new.
  useEffect(() => { if (data?.unread) api('/nudges/seen', { method: 'POST' }).then(() => window.dispatchEvent(new Event('nudges-seen'))); }, [data?.unread]);
  if (!data) return <p className={error ? 'error' : 'muted'}>{error ?? 'Loading…'}</p>;
  if (!data.items.length) return <section className="card"><p className="muted">All quiet ✌️ Nudges show up here when one of your rules has something to say.</p></section>;
  return <section className="card"><NudgeList items={data.items} onDismiss={(id) => api(`/nudges/${id}`, { method: 'DELETE' }).then(reload)} /></section>;
}

export function Nudges({ sub }: { sub?: string }) {
  if (sub === 'new') return <RuleForm id="new" />;
  if (sub?.startsWith('rule-')) return <RuleForm key={sub} id={sub.slice(5)} />;
  const rules = sub === 'rules';
  return (
    <>
      <div className="page-head">
        <div><h1>Nudges</h1><p className="muted">Little heads-ups, on your terms. You decide when, why and what they say.</p></div>
        <a className="button primary" href="#nudges/new">+ New rule</a>
      </div>
      <div className="toolbar"><div className="seg"><a className={rules ? '' : 'on'} href="#nudges">Inbox</a><a className={rules ? 'on' : ''} href="#nudges/rules">Rules</a></div></div>
      {rules ? <Rules /> : <Inbox />}
    </>
  );
}
