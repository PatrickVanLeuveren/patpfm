import { useState } from 'react';
import { api, iso, money, money0 } from './api';
import { useData } from './main';

const STATE: Record<string, [string, string]> = {
  reached: ['Reached 🎉', 'good'], ahead: ['Ahead of schedule', 'good'], on_track: ['On track', 'good'],
  behind: ['Behind schedule', 'warn'], overdue: ['Past the target date', 'warn'], not_started: ['Starts later', ''],
};
const euros = (v: string) => Math.round(Number(String(v).replace(',', '.')) * 100);
const dayYear = (s: string) => new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const inMonths = (n: number) => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() + n); return iso(d); };

function GoalForm({ goal, categories, onDone }: { goal?: any; categories: any[]; onDone: () => void }) {
  const [f, setF] = useState<any>(goal
    ? { name: goal.name, categoryId: goal.categoryId ?? '', target: String(goal.target / 100), balance: String(goal.balance / 100), startDate: goal.startDate, targetDate: goal.targetDate, monthly: goal.monthlyReservation ? String(goal.monthlyReservation / 100) : '' }
    : { name: '', categoryId: '', target: '', balance: '', startDate: iso(new Date()), targetDate: inMonths(12), monthly: '' });
  const [error, setError] = useState('');
  const set = (p: any) => setF({ ...f, ...p });
  const body = { name: f.name, categoryId: f.categoryId || null, targetAmount: euros(f.target || '0'), balance: euros(f.balance || '0'), startDate: f.startDate, targetDate: f.targetDate, monthlyReservation: euros(f.monthly || '0') };
  const save = () => api(goal ? `/goals/${goal.id}` : '/goals', { method: goal ? 'PATCH' : 'POST', body }).then(onDone).catch((e) => setError(e.message));
  return (
    <section className="card goal-form">
      <h2>{goal ? `Change ${goal.name}` : 'New savings goal'}</h2>
      <div className="fields">
        <label>Name<input autoFocus value={f.name} maxLength={80} placeholder="e.g. Summer trip" onChange={(e) => set({ name: e.target.value })} /></label>
        <label>Category <span className="muted">(optional)</span>
          <select value={f.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>
            <option value="">None</option>
            {categories.filter((c) => c.kind === 'expense').map((c) => <option key={c.id} value={c.id}>{'  '.repeat(c.level - 1)}{c.icon} {c.name}</option>)}
          </select></label>
        <label>Target amount in €<input inputMode="decimal" value={f.target} placeholder="1500" onChange={(e) => set({ target: e.target.value })} /></label>
        <label>Saved so far in €<input inputMode="decimal" value={f.balance} placeholder="0" onChange={(e) => set({ balance: e.target.value })} /></label>
        <label>Start date<input type="date" value={f.startDate} onChange={(e) => set({ startDate: e.target.value })} /></label>
        <label>Target date<input type="date" value={f.targetDate} onChange={(e) => set({ targetDate: e.target.value })} /></label>
        <label className="span2">Set aside each month in € <span className="muted">(optional: this amount is kept out of your free to spend)</span><input inputMode="decimal" value={f.monthly} placeholder="0" onChange={(e) => set({ monthly: e.target.value })} /></label>
      </div>
      <div className="row end">
        {error && <span className="error">{error}</span>}
        <button onClick={onDone}>Cancel</button>
        <button className="primary" disabled={!f.name.trim() || !(body.targetAmount > 0)} onClick={save}>{goal ? 'Save' : 'Add goal'}</button>
      </div>
    </section>
  );
}

function GoalCard({ g, milestones, onEdit, reload }: { g: any; milestones: number[]; onEdit: () => void; reload: () => void }) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [state, tone] = STATE[g.state];
  const move = (sign: 1 | -1) => api(`/goals/${g.id}`, { method: 'PATCH', body: { deposit: sign * euros(amount) } })
    .then((r) => { setAmount(''); setNote(r.nudges ? 'Milestone reached: see your nudges 🔔' : ''); reload(); }).catch((e) => setNote(e.message));
  const pct = Math.min(100, g.progress);
  const expected = g.target > 0 ? Math.min(100, (g.expectedByNow / g.target) * 100) : 0;
  return (
    <section className="card goal">
      <div className="row between">
        <div className="row"><span className="ava">{g.icon}</span><div><h2>{g.name}</h2><div className="muted small">{g.category ? `${g.category} · ` : ''}{dayYear(g.startDate)} → {dayYear(g.targetDate)}</div></div></div>
        <span className={`status ${tone}`}>{state}</span>
      </div>
      <div className="goal-amount"><b>{money(g.balance)}</b><span className="muted"> of {money0(g.target)} · {Math.floor(g.progress)}%</span></div>
      <div className="meter" role="img" aria-label={`${Math.floor(g.progress)}% saved; by now ${Math.round(expected)}% would be on schedule`}>
        {pct > 0 && <i style={{ width: `${pct}%` }} />}
        {milestones.filter((m) => m < 100).map((m) => <span key={m} className={`tick ${g.progress >= m ? 'done' : ''}`} style={{ left: `${m}%` }} />)}
        {g.state !== 'reached' && g.state !== 'not_started' && <span className="due" style={{ left: `${expected}%` }} title={`On schedule you would have ${money0(g.expectedByNow)} by now`} />}
      </div>
      <div className="meter-scale muted small">{milestones.filter((m) => m < 100).map((m) => <span key={m} style={{ left: `${m}%` }}>{m}%</span>)}</div>
      <dl className="goal-facts">
        <div><dt>Still to save</dt><dd>{money0(g.remaining)}</dd></div>
        <div><dt>Should be at by now</dt><dd>{g.state === 'not_started' ? '—' : money0(g.expectedByNow)}</dd></div>
        <div><dt>Pace</dt><dd>{g.pace === null ? '—' : `${g.pace}%`}</dd></div>
        <div><dt>Needed per month</dt><dd>{g.remaining ? money0(g.neededPerMonth) : '—'}</dd></div>
        <div><dt>{g.daysLeft >= 0 ? 'Days left' : 'Days late'}</dt><dd>{Math.abs(g.daysLeft)}</dd></div>
        {g.monthlyReservation > 0 && <div><dt>Set aside monthly</dt><dd>{money0(g.monthlyReservation)}</dd></div>}
      </dl>
      <div className="row goal-actions">
        <label className="inline">€<input inputMode="decimal" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <button className="primary" disabled={!(euros(amount || '0') > 0)} onClick={() => move(1)}>Add money</button>
        <button disabled={!(euros(amount || '0') > 0)} onClick={() => move(-1)}>Take out</button>
        <span className="grow" />
        <button className="link" onClick={onEdit}>Change</button>
        <button className="link" onClick={() => confirm(`Remove the goal "${g.name}"?`) && api(`/goals/${g.id}`, { method: 'DELETE' }).then(reload)}>Remove</button>
      </div>
      {note && <p className="muted small">{note}</p>}
    </section>
  );
}

export function Goals() {
  const { data, error, reload } = useData<any>('/goals');
  const categories = useData<any[]>('/categories');
  const [form, setForm] = useState<string | null>(null);
  if (!data) return <p className={error ? 'error' : 'muted'}>{error ?? 'Loading…'}</p>;
  const done = () => { setForm(null); reload(); };
  const total = data.goals.reduce((a: number, g: any) => a + g.balance, 0);
  return (
    <>
      <div className="page-head">
        <div><h1>Goals</h1><p className="muted">Save towards something with a target and a date. The marker on each bar shows where a steady saver would be today.</p></div>
        <div className="row"><button className="primary" onClick={() => setForm('new')}>+ New goal</button></div>
      </div>
      {form === 'new' && <GoalForm categories={categories.data ?? []} onDone={done} />}
      {!data.goals.length && form !== 'new' && <section className="card"><p className="muted">No goals yet. Add one and you get a nudge at 25, 50, 75 and 100% — and a heads-up when you fall behind.</p></section>}
      {data.goals.length > 1 && <p className="muted">{money(total)} saved across {data.goals.length} goals.</p>}
      <div className="grid2 goals">
        {data.goals.map((g: any) => form === g.id
          ? <GoalForm key={g.id} goal={g} categories={categories.data ?? []} onDone={done} />
          : <GoalCard key={g.id} g={g} milestones={data.milestones} onEdit={() => setForm(g.id)} reload={reload} />)}
      </div>
      {data.goals.length > 0 && <p className="muted small">Nudges for goals: a message at every milestone, and one when your pace drops below {data.onTrackFrom}% of schedule. Change the wording or the limits under <a href="#nudges/rules">Nudges</a>; the number behind it is the calculation <a href="#calculations">Savings pace</a>.</p>}
    </>
  );
}
