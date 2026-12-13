import { useState } from 'react';
import { api, day, money } from './api';
import { useData } from './main';
import { AdminNote } from './adminmark';
import { Feeds, Logo } from './merchant';
import { ConnectionInfo, iban } from './accounts';
import { sampleIban } from './iban';

const TYPES: Record<string, string> = { current: 'Current account', savings: 'Savings', credit_card: 'Credit card', cash: 'Cash', other: 'Other' };
const euros = (v: string) => Math.round(Number(v.replace(',', '.')) * 100);

/** Runs a change, shows what went wrong, reloads the list. */
function useAction(reload: () => void) {
  const [error, setError] = useState('');
  const run = (p: Promise<unknown>) => p.then(() => { setError(''); reload(); return true; }).catch((e) => { setError(e.message); return false; });
  return { error, run };
}

export function Accounts() {
  const { data, error, reload } = useData<any[]>('/accounts');
  const [note, setNote] = useState('');
  const act = useAction(reload);
  const [form, setForm] = useState<any>(null);
  if (!data) return <p className={error ? 'error' : 'muted'}>{error ?? 'Loading…'}</p>;
  const patch = (id: string, body: any) => act.run(api(`/accounts/${id}`, { method: 'PATCH', body }));
  const connect = (a: any, path: 'refresh' | 'consent') => { setNote(''); act.run(api(`/accounts/${a.id}/${path}`, { method: 'POST' }).then((r: any) =>
    setNote(path === 'consent' ? `Permission for ${a.brandName ?? a.name} renewed for 180 days.` : `${a.brandName ?? a.name} refreshed: ${r.transactions ? `${r.transactions} new transaction${r.transactions === 1 ? '' : 's'}` : 'nothing new'}.${r.emulated ? '' : ' New transactions follow through the feed.'}`))); };
  const add = async () => { if (await act.run(api('/accounts', { method: 'POST', body: { name: form.name, ref: form.ref, type: form.type, balance: euros(form.balance || '0'), source: form.source, brandName: form.brand, logoUrl: form.logo } }))) setForm(null); };
  return (
    <section className="card">
      <div className="row between"><h2>Accounts</h2>{!form && <button onClick={() => setForm({ name: '', ref: '', type: 'current', balance: '', source: 'internal', brand: '', logo: '' })}>+ Add account</button>}</div>
      <p className="muted small">Payment accounts, savings accounts and credit cards, held here or at another bank (PSD2). An account at another bank is shown under its brand name, your own under the name you give it. For those you see when it was last refreshed and until when the permission to read it runs (180 days at a time). Uploads find an account by its number. "Counts for free to spend" decides whether its balance and payments are part of your free-to-spend amount.</p>
      {form && (
        <div className="row form-row">
          <input placeholder="Name (your alias)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input placeholder="Account number (IBAN)" value={form.ref} onChange={(e) => setForm({ ...form, ref: e.target.value })} />
          <button type="button" className="link small" data-sample-iban title="A made-up but valid account number (bank code DEMO); payments from it are answered by the stand-in bank" onClick={() => setForm({ ...form, ref: sampleIban().replace(/\s/g, '') })}>Example IBAN</button>
          <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} aria-label="Held at"><option value="internal">Held here</option><option value="psd2">Other bank (PSD2)</option></select>
          <input placeholder="Brand name, e.g. the bank" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
          <input placeholder="Logo address (https), optional" value={form.logo} onChange={(e) => setForm({ ...form, logo: e.target.value })} />
          <input placeholder="Balance in €" inputMode="decimal" value={form.balance} onChange={(e) => setForm({ ...form, balance: e.target.value })} />
          <button className="primary" disabled={!form.name.trim() || !form.ref.trim() || Number.isNaN(euros(form.balance || '0'))} onClick={add}>Add</button>
          <button onClick={() => setForm(null)}>Cancel</button>
        </div>
      )}
      {act.error && <p className="error">{act.error}</p>}
      {note && !act.error && <p className="muted small" role="status">{note}</p>}
      <table className="tx admin labelled">
        <thead><tr><th>Name</th><th>Brand and logo</th><th>Kind</th><th>Held at</th><th className="num">Balance</th><th>Counts for free to spend</th><th className="num">Transactions</th><th /></tr></thead>
        <tbody>
          {data.map((a) => (
            <tr key={a.id} className={a.status === 'archived' ? 'off' : ''}>
              <td><div className="row nowrap"><Logo src={a.logoUrl} icon={a.type === 'savings' ? '🐖' : a.type === 'credit_card' ? '💳' : '🏦'} /><div className="grow"><input className="bare" aria-label="Name" defaultValue={a.name} onBlur={(e) => e.target.value.trim() && e.target.value !== a.name && patch(a.id, { name: e.target.value })} /><div className="muted small nowrap">{iban(a.ref)}</div></div></div></td>
              <td data-label="Brand and logo"><div className="stack"><input className="bare" aria-label="Brand name" placeholder="Brand name" key={`b${a.brandName}`} defaultValue={a.brandName ?? ''} onBlur={(e) => e.target.value.trim() !== (a.brandName ?? '') && patch(a.id, { brandName: e.target.value })} />
                <input className="bare small" aria-label="Logo address" placeholder="Logo address (https)" key={`l${a.logoUrl}`} defaultValue={a.logoUrl ?? ''} onBlur={(e) => e.target.value.trim() !== (a.logoUrl ?? '') && patch(a.id, { logoUrl: e.target.value.trim() })} /></div></td>
              <td data-label="Kind"><select value={a.type} onChange={(e) => patch(a.id, { type: e.target.value })}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
              <td data-label="Held at"><select value={a.source} onChange={(e) => patch(a.id, { source: e.target.value })}><option value="internal">Here</option><option value="psd2">Other bank (PSD2)</option></select>
                {a.connection && <ConnectionInfo a={a} act={(p) => connect(a, p)} />}</td>
              <td data-label="Balance in €" className="num"><input className="bare num" key={a.balance} defaultValue={(a.balance / 100).toFixed(2)} title={money(a.balance)}
                onBlur={(e) => !Number.isNaN(euros(e.target.value)) && euros(e.target.value) !== Number(a.balance) && patch(a.id, { balance: euros(e.target.value) })} /></td>
              <td data-label="Counts for free to spend"><button className={`switch ${a.inFreeToSpend ? 'on' : ''}`} role="switch" aria-checked={a.inFreeToSpend} onClick={() => patch(a.id, { inFreeToSpend: !a.inFreeToSpend })}><i /></button></td>
              <td data-label="Transactions" className="num"><a href="#transactions">{a.transactions}</a></td>
              <td className="num"><button className="link" onClick={() => patch(a.id, { status: a.status === 'active' ? 'archived' : 'active' })}>{a.status === 'active' ? 'Archive' : 'Restore'}</button></td>
            </tr>
          ))}
          {!data.length && <tr><td colSpan={8} className="muted">No accounts yet. Add one, or upload transactions: unknown account numbers are added by themselves.</td></tr>}
        </tbody>
      </table>
    </section>
  );
}

function Users() {
  const { data, error, reload } = useData<any[]>('/admin/users');
  const protos = useData<any[]>('/prototypes').data ?? [];
  const act = useAction(reload);
  const [form, setForm] = useState<any>(null);
  if (!data) return <p className={error ? 'error' : 'muted'}>{error ?? 'Loading…'}</p>;
  const patch = (id: string, body: any) => act.run(api(`/admin/users/${id}`, { method: 'PATCH', body }));
  const add = async () => { if (await act.run(api('/admin/users', { method: 'POST', body: form }))) setForm(null); };
  const reset = (u: any) => { const p = prompt(`New password for ${u.name} (at least 10 characters)`); if (p) patch(u.id, { password: p }); };
  return (
    <section className="card">
      <div className="row between"><h2>Users</h2>{!form && <button onClick={() => setForm({ name: '', login: '', password: '', role: 'user', prototype: '' })}>+ Add user</button>}</div>
      <p className="muted small">Every user has their own accounts, transactions, calculations and nudges. Administrators can manage users; nobody sees another user's money.</p>
      {form && (
        <div className="row form-row">
          <input placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input placeholder="Sign-in name" autoCapitalize="none" value={form.login} onChange={(e) => setForm({ ...form, login: e.target.value })} />
          <input placeholder="Password (10+ characters)" type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}><option value="user">User</option><option value="administrator">Administrator</option></select>
          <select aria-label="Data to start with" value={form.prototype} onChange={(e) => setForm({ ...form, prototype: e.target.value })}>
            <option value="">Starts empty</option>
            {protos.map((p) => <option key={p.key} value={p.key}>Example: {p.name} ({p.age})</option>)}
          </select>
          {form.prototype && <p className="muted small proto-note">{protos.find((p) => p.key === form.prototype)?.summary} Two accounts, two years of transactions and goals are made up for this user.</p>}
          <button className="primary" disabled={!form.name.trim() || !form.login.trim() || form.password.length < 10} onClick={add}>Add</button>
          <button onClick={() => setForm(null)}>Cancel</button>
        </div>
      )}
      {act.error && <p className="error">{act.error}</p>}
      <table className="tx admin labelled">
        <thead><tr><th>Name</th><th>Signs in as</th><th>Role</th><th className="num">Accounts</th><th className="num">Transactions</th><th>Latest</th><th>Access</th><th /></tr></thead>
        <tbody>
          {data.map((u) => (
            <tr key={u.id} className={u.status === 'active' ? '' : 'off'}>
              <td><input className="bare" defaultValue={u.name} onBlur={(e) => e.target.value.trim() && e.target.value !== u.name && patch(u.id, { name: e.target.value })} />{u.you && <span className="chip">you</span>}</td>
              <td data-label="Signs in as" className="muted small">{u.login ?? 'server password, no name'}</td>
              <td data-label="Role"><select value={u.role} disabled={u.you} onChange={(e) => patch(u.id, { role: e.target.value })}><option value="user">User</option><option value="administrator">Administrator</option></select></td>
              <td data-label="Accounts" className="num">{u.accounts}</td>
              <td data-label="Transactions" className="num">{u.transactions}</td>
              <td data-label="Latest transaction" className="muted small">{u.lastTransaction ? day(u.lastTransaction) : '—'}</td>
              <td data-label="Can sign in"><button className={`switch ${u.status === 'active' ? 'on' : ''}`} role="switch" aria-checked={u.status === 'active'} disabled={u.you} title={u.status === 'active' ? 'Block sign-in' : 'Allow sign-in'}
                onClick={() => patch(u.id, { status: u.status === 'active' ? 'suspended' : 'active' })}><i /></button></td>
              <td className="num">{u.login && <button className="link" onClick={() => reset(u)}>New password</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const T_STATUS: Record<string, [string, string]> = {
  requested: ['Asked', 'warn'], accepted: ['Accepted by bank', 'warn'], executed: ['Moved', 'good'], rejected: ['Refused', ''], failed: ['Failed', ''], expired: ['No answer', ''],
};

/**
 * Transfers the app asked for, and a test bench that stands in for Kafka and the bank:
 * publish what is waiting, then answer as the bank would.
 */
function Transfers({ role }: { role: string }) {
  const { data, reload } = useData<any>('/transfers');
  const [note, setNote] = useState('');
  if (!data) return null;
  const admin = role === 'administrator';
  const say = (p: Promise<string>) => p.then((m) => { setNote(m); reload(); }).catch((e) => setNote(e.message));
  const relay = () => say(api('/outbox/relay', { method: 'POST', body: {} }).then((r) => r.published ? `${r.published} event${r.published > 1 ? 's' : ''} published on ${data.topics.requests}` : 'Nothing was waiting'));
  const result = (t: any, status: string, extra: object = {}) => say(api('/feeds/transfer-results', { method: 'POST', body: { records: [{ requestId: t.id, status, eventId: `manual-${status}-${t.id.slice(0, 8)}`, occurredAt: new Date().toISOString(), ...extra }] } })
    .then((r) => r.applied ? `${status} applied` : r.duplicates ? 'This outcome was already received: nothing changed' : 'Received, but it changes nothing any more'));
  const waiting = data.transfers.filter((t: any) => !t.publishedAt).length;
  return (
    <section className="card">
      <div className="row between"><h2>Transfer requests</h2>{admin && <button onClick={relay} disabled={!waiting}>Publish waiting{waiting ? ` (${waiting})` : ''}</button>}</div>
      <p className="muted small">The app never moves money. It publishes a request on <code>{data.topics.requests}</code> and hears the outcome on <code>{data.topics.results}</code> (<code>POST /api/feeds/transfer-results</code>).{admin && ' The buttons here stand in for the relay and for the bank.'}</p>
      {!data.transfers.length ? <p className="muted">No transfers asked yet. On payday, "Move it for me" under Goals makes one.</p> : (
        <table className="tx admin labelled transfers">
          <thead><tr><th>Transfer</th><th>Asked</th><th className="num">Amount</th><th>Status</th>{data.camunda && <th>Process</th>}{admin && <th>Answer as the bank</th>}</tr></thead>
          <tbody>
            {data.transfers.map((t: any) => {
              const live = t.status === 'requested' || t.status === 'accepted';
              return (
                <tr key={t.id}>
                  <td>{t.fromAccount} → {t.toAccount}<div className="muted small">{t.publishedAt ? 'published' : 'waiting to be published'}{t.confirmedBy ? ` · ${t.confirmedBy === 'booking' ? 'confirmed by the booking' : t.confirmedBy === 'timeout' ? 'given up after the deadline' : 'by result event'}` : ''}{t.reason ? ` · ${t.reason}` : ''}</div></td>
                  <td data-label="Asked">{day(t.requestedAt.slice(0, 10))}</td>
                  <td data-label="Amount" className="num">{money(t.amount)}</td>
                  <td data-label="Status"><span className={`status ${T_STATUS[t.status][1]}`}>{T_STATUS[t.status][0]}</span></td>
                  {data.camunda && <td data-label="Process"><Process t={t} /></td>}
                  {admin && <td data-label="Answer as the bank">{live && t.publishedAt ? (
                    <div className="row wrap">
                      {t.status === 'requested' && <button onClick={() => result(t, 'ACCEPTED')}>Accept</button>}
                      <button onClick={() => result(t, 'EXECUTED', { bankReference: `BNK-${t.id.slice(0, 6)}` })}>Execute</button>
                      <button onClick={() => result(t, 'REJECTED', { reasonCode: 'INSUFFICIENT_FUNDS', reasonText: 'There was not enough money in the account.' })}>Reject</button>
                    </div>) : <span className="muted small">{live ? 'publish it first' : '—'}</span>}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {note && <p className="muted small" role="status">{note}</p>}
    </section>
  );
}

const P_OUTCOME: Record<string, string> = { executed: 'Money moved', executed_late: 'Moved after all', not_carried_out: 'Not carried out' };

/** What the process in Camunda concluded about one transfer, and whether the app agrees. */
function Process({ t }: { t: any }) {
  if (!t.processLink) return <span className="muted small">{t.status === 'requested' || t.status === 'accepted' ? 'following' : 'not reported'}</span>;
  return (
    <div>
      {t.processOutcome ? <span className={`status ${t.processAgrees === false ? 'bad' : t.processOutcome === 'not_carried_out' ? '' : 'good'}`} title={t.processAgrees === false ? 'Camunda concluded something else than the app' : 'Camunda agrees with the app'}>{P_OUTCOME[t.processOutcome] ?? t.processOutcome}{t.processAgrees === false ? ' ≠ app' : ''}</span> : <span className="muted small">following</span>}
      <div className="small"><a href={t.processLink} target="_blank" rel="noreferrer">Open in Operate</a></div>
    </div>
  );
}

const PROCESS_NAMES: Record<string, string> = { 'pfm-transfer-request': 'Transfer request', 'pfm-bill-cover': 'Bill cover', 'pfm-scheduled-payment': 'Scheduled payment', 'pfm-bank-consent': 'Bank permission' };
const R_OUTCOME: Record<string, string> = {
  executed: 'money moved', executed_late: 'moved after all', not_carried_out: 'not carried out', covered: 'bill covered', cover_failed: 'cover failed',
  not_possible: 'could not cover', date_paid: 'date paid', date_skipped: 'date skipped', ended: 'order ended',
  renewed: 'permission renewed', stopped: 'account removed', expired: 'permission ended',
};
const UNITS = ['year', 'month', 'week', 'day', 'hour', 'minute', 'second'];
/** An ISO 8601 duration in words: PT4H → 4 hours, P1DT2H → 1 day 2 hours. */
const inWords = (iso: string) => {
  const m = /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso);
  if (!m) return iso;
  return UNITS.map((unit, i) => (m[i + 1] ? `${m[i + 1]} ${unit}${m[i + 1] === '1' ? '' : 's'}` : '')).filter(Boolean).join(' ') || iso;
};
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

/** The connection with Camunda: which processes are deployed, what is waiting, what came back. Administrators only. */
function Camunda() {
  const { data, reload } = useData<any>('/admin/camunda');
  const [note, setNote] = useState('');
  if (!data || !data.enabled) return null;
  const send = () => api('/admin/camunda/relay', { method: 'POST', body: {} }).then((r: any) => { setNote(r.sent ? `${r.sent} message${r.sent > 1 ? 's' : ''} sent` : r.waiting ? 'Camunda could not take them now; the relay keeps trying' : 'Nothing was waiting'); reload(); }).catch((e) => setNote(e.message));
  const problem = data.deployError || data.relay.error || data.worker.error;
  return (
    <section className="card">
      <div className="row between"><h2>Processes in Camunda</h2><div className="row"><button onClick={reload}>Refresh</button><button onClick={send} disabled={!data.waiting}>Send now{data.waiting ? ` (${data.waiting})` : ''}</button></div></div>
      <p className="muted small">Camunda follows transfers, bill cover and scheduled payments as processes, reminds people before their permission to read a bank account ends, and asks an administrator to look into a transfer the bank does not carry out. The app stays in charge: if Camunda is away, events wait here and are sent when it is back. <a href={data.operateUrl} target="_blank" rel="noreferrer">Open Operate</a></p>
      <table className="tx admin labelled">
        <tbody>
          <tr><td>Processes</td><td>{data.deployed ? data.deployed.processes.map((p: any) => `${PROCESS_NAMES[p.id] ?? p.id} v${p.version}`).join(', ') : <span className="status bad">not deployed</span>}</td></tr>
          <tr><td>Events to send</td><td>{data.waiting ? <span className="status warn">{data.waiting} waiting since {when(data.oldestWaiting)}</span> : <span className="status good">none waiting</span>}<span className="muted small"> · last round {when(data.relay.at)}, {data.relay.sent} sent since start</span></td></tr>
          <tr><td>Tasks for you</td><td>{data.openTasks === null ? <span className="muted">Tasklist cannot be asked now</span> : data.openTasks ? <span className="status warn">{data.openTasks} open</span> : <span className="status good">none open</span>}<span className="muted small"> · a transfer without an answer from the bank for {inWords(data.escalateAfter)} becomes a task</span> <a href={data.tasklistUrl} target="_blank" rel="noreferrer">Open Tasklist</a></td></tr>
          <tr><td>Reports back</td><td>{data.worker.reported} since start, {data.worker.nudged} reminder{data.worker.nudged === 1 ? '' : 's'} sent<span className="muted small"> · last asked {when(data.worker.at)}</span></td></tr>
          <tr><td>Sign-in</td><td>{data.auth === 'oauth' ? 'OAuth client' : data.auth === 'basic' ? 'User and password' : 'none'} at <code>{data.url}</code></td></tr>
        </tbody>
      </table>
      {problem && <p className="error small" role="alert">{problem}</p>}
      {data.parked.length > 0 && (<>
        <h3>Parked: Camunda kept refusing these</h3>
        <ul className="small">{data.parked.map((p: any) => <li key={p.outboxId}><code>{p.message}</code> (outbox {p.outboxId}, {when(p.parkedAt)}): {p.error}</li>)}</ul>
      </>)}
      <h3>Last reported</h3>
      {!data.recent.length ? <p className="muted small">Nothing reported yet. A transfer, a covered bill, a scheduled payment or a bank account with permission to read it starts a process.</p> : (
        <table className="tx admin labelled">
          <thead><tr><th>Process</th><th>Outcome</th><th>When</th><th></th></tr></thead>
          <tbody>{data.recent.map((r: any, i: number) => (
            <tr key={i}><td>{PROCESS_NAMES[r.processId] ?? r.processId}</td><td data-label="Outcome">{R_OUTCOME[r.outcome] ?? r.outcome}</td><td data-label="When">{when(r.reportedAt)}</td><td>{r.link && <a href={r.link} target="_blank" rel="noreferrer">Operate</a>}</td></tr>
          ))}</tbody>
        </table>
      )}
      {note && <p className="muted small" role="status">{note}</p>}
    </section>
  );
}

export function Admin({ role }: { role: string }) {
  return (
    <>
      <div className="page-head"><div><h1>Admin</h1><p className="muted">{role === 'administrator' ? 'The people who can sign in, the' : 'The'} transfer test bench and manual entry for the data feeds. Your own accounts are under Preferences.</p></div></div>
      <AdminNote />
      {role === 'administrator' && <Users />}
      <Transfers role={role} />
      {role === 'administrator' && <Camunda />}
      <Feeds />
    </>
  );
}

/** Calculation results pinned to a screen. Shows nothing when none are pinned. */
export function Tiles({ slot }: { slot: string }) {
  const { data } = useData<any[]>(`/placements?slot=${slot}`);
  if (!data?.length) return null;
  return (
    <div className="tiles">
      {data.map((p) => (
        <a key={p.id} className="card tile" href={`#calculations/${p.calculationId}`} title={p.description ?? 'Open the calculation'}>
          <span className="muted small">{p.name}</span>
          <b className={p.error ? 'error' : ''}>{p.error ? 'Needs fixing' : p.text}</b>
        </a>
      ))}
    </div>
  );
}
