import { useState } from 'react';
import type { NudgeView } from '@patpfm/api-contract';
import { api, day, money } from './api';
import { noteActed, nudgeHref } from './paylink';
import { useData } from './usedata';
import { Logo } from './logo';

/**
 * Bills that do not fit the balance: what the app did or will do about each, the settings for
 * covering them from another account, and the push message for when that is not possible.
 */

const longDay = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
const TRANSFER: Record<string, string> = { requested: 'Asked the bank', accepted: 'Bank is on it', executed: 'Moved' };

interface Row {
  name: string;
  date: string;
  amount: number;
  short: number;
  account: string;
  from?: string | null;
  state: 'covered' | 'planned' | 'open';
  label: string;
  note?: string | null;
}

/** One line for a bill, whether it is still ahead or already dealt with. */
const upcomingRow = (u: any, source: string | undefined, today: string): Row =>
  u.action === 'cover'
    ? { ...u, from: source, state: 'planned', label: u.actsOn <= today ? 'Covering now' : `Covers on ${day(u.actsOn)}` }
    : { ...u, state: 'open', label: 'Will not fit', note: u.whyText };
const recentRow = (r: any): Row =>
  r.outcome === 'covered'
    ? { ...r, from: r.fromAccount, state: 'covered', label: TRANSFER[r.transferStatus] ?? 'Covered' }
    : { ...r, state: 'open', label: 'Not covered', note: r.why };

/** The bill as one bar: what the account holds for it, and the part that comes from elsewhere or is missing. */
function CoverBar({ r }: { r: Row }) {
  const own = Math.max(0, r.amount - r.short);
  const pct = Math.min(96, Math.max(4, (own / r.amount) * 100));
  const rest =
    r.state === 'open' ? `${money(r.short)} missing` : `${money(r.short)} from ${r.from ?? 'another account'}`;
  return (
    <div className="cover-bar-wrap">
      <div className="cover-bar" role="img" aria-label={`${money(r.amount)}: ${money(own)} in ${r.account}, ${rest}`}>
        {own > 0 && <span className="own" style={{ width: `${pct}%` }} />}
        <span className={r.state === 'open' ? 'missing' : 'moved'} style={{ width: `${own > 0 ? 100 - pct : 100}%` }} />
      </div>
      <div className="cover-key small">
        {own > 0 && (
          <span>
            <i className="own" />
            {money(own)} in {r.account}
          </span>
        )}
        <span>
          <i className={r.state === 'open' ? 'missing' : 'moved'} />
          {rest}
        </span>
      </div>
    </div>
  );
}

function CoverItem({ r }: { r: Row }) {
  return (
    <div className={`cover-item ${r.state}`} data-cover-item={r.state}>
      <span className="ava" aria-hidden="true">
        {r.state === 'covered' ? '✅' : r.state === 'planned' ? '🛟' : '⚠️'}
      </span>
      <div>
        <div className="row between nowrap">
          <b>{r.name}</b>
          <span className={`status ${r.state === 'open' ? 'warn' : 'good'}`}>{r.label}</span>
        </div>
        <div className="muted small">
          {money(r.amount)} due {longDay(r.date)}
        </div>
        <CoverBar r={r} />
        {r.note && <p className="small cover-note">{r.note}</p>}
      </div>
    </div>
  );
}

function Counts({ c }: { c: any }) {
  return (
    <div className="cover-counts" data-cover-counts>
      <div>
        <b>{c.covered}</b>
        <span className="muted small">covered</span>
      </div>
      <div>
        <b>{c.notCovered}</b>
        <span className="muted small">not covered</span>
      </div>
      <div>
        <b>{money(c.moved)}</b>
        <span className="muted small">moved for you</span>
      </div>
      <span className="muted small">last 90 days</span>
    </div>
  );
}

/** Home: shown when a bill ahead does not fit, or when one was dealt with recently. */
export function CoverHome() {
  const { data, reload } = useData<any>('/bill-cover');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const s = data.settings;
  // the same settings as under Preferences, changed where the bills are shown
  const save = (body: Record<string, unknown>) => {
    setBusy(true);
    api('/bill-cover', { method: 'PUT', body })
      .then(() => {
        setError('');
        reload();
        window.dispatchEvent(new Event('nudges-seen'));
      })
      .catch((e) => setError(e.message))
      .finally(() => setBusy(false));
  };
  const rows = [
    ...data.upcoming.map((u: any) => upcomingRow(u, data.settings.account?.name, data.today)),
    ...data.recent.filter((r: any) => r.date >= data.today).map(recentRow),
  ];
  if (!rows.length) return null;
  const open = rows.filter((r) => r.state === 'open').length;
  return (
    <section className="card" data-bill-cover>
      <div className="row between">
        <h2>{open ? `${open} bill${open > 1 ? 's' : ''} will not fit` : 'Your bills are covered'}</h2>
        <a href="#preferences">More settings ›</a>
      </div>
      <p className="muted">
        {open
          ? 'A payment ahead is larger than what will be in the account it is taken from.'
          : `Money from ${data.settings.account?.name ?? 'another account'} makes up the difference, so every payment can go through.`}
      </p>
      <div className="cover-quick" data-cover-quick>
        <label>
          <span>Cover from</span>
          <select
            aria-label="Account to cover bills from"
            value={s.accountId ?? ''}
            disabled={busy}
            onChange={(e) => save(e.target.value ? { accountId: e.target.value } : { accountId: null, enabled: false })}
          >
            <option value="">Choose an account…</option>
            {data.accounts.map((a: any) => (
              <option key={a.id} value={a.id}>
                {a.name} · {money(a.balance)}
              </option>
            ))}
          </select>
        </label>
        <label className="cover-quick-switch">
          <span>{s.enabled ? 'Covering automatically' : 'Cover automatically'}</span>
          <button
            className={`switch ${s.enabled ? 'on' : ''}`}
            role="switch"
            aria-checked={s.enabled}
            aria-label="Cover bills automatically"
            disabled={busy}
            onClick={() => save({ enabled: !s.enabled })}
          >
            <i />
          </button>
        </label>
        {!s.enabled && (
          <span className="muted small cover-quick-note">
            {s.accountId
              ? 'Off: you get a push message when a bill does not fit.'
              : 'Choose the account to take the missing amount from, then switch it on.'}
          </span>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="cover-list">
        {rows.slice(0, 4).map((r, i) => (
          <CoverItem key={i} r={r} />
        ))}
      </div>
      {rows.length > 4 && <p className="muted small">and {rows.length - 4} more under Preferences</p>}
      {(data.counts.covered > 0 || data.counts.notCovered > 0) && <Counts c={data.counts} />}
    </section>
  );
}

/** Preferences: switch covering on, choose the account and how far ahead; with what is ahead and what happened. */
export function CoverSettings() {
  const { data, reload } = useData<any>('/bill-cover');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const s = data.settings;
  const save = (body: Record<string, unknown>) => {
    setBusy(true);
    api('/bill-cover', { method: 'PUT', body })
      .then(() => {
        setError('');
        reload();
        window.dispatchEvent(new Event('nudges-seen'));
      })
      .catch((e) => setError(e.message))
      .finally(() => setBusy(false));
  };
  const upcoming: Row[] = data.upcoming.map((u: any) => upcomingRow(u, s.account?.name, data.today));
  const recent: Row[] = data.recent.map(recentRow);
  return (
    <section className="card" id="preferences-cover" data-cover-settings>
      <h2>Cover bills that don't fit</h2>
      <p className="muted small">
        When an expected payment is larger than what is in the account it is taken from, the app can ask your bank to
        move the missing amount from an account you choose. The app does not move money itself: it sends the request and
        follows what the bank does with it.
      </p>
      <ol className="cover-flow" aria-label="How it works">
        <li>
          <span aria-hidden="true">🔮</span>
          <b>A bill won't fit</b>
          <small>seen {s.leadDays === 0 ? 'on the day' : `${s.leadDays} day${s.leadDays > 1 ? 's' : ''} ahead`}</small>
        </li>
        <li>
          <span aria-hidden="true">📨</span>
          <b>Transfer is requested</b>
          <small>only what is missing</small>
        </li>
        <li>
          <span aria-hidden="true">🔔</span>
          <b>You get a nudge</b>
          <small>nothing to do</small>
        </li>
        <li className="alt">
          <span aria-hidden="true">📲</span>
          <b>Not possible?</b>
          <small>a push message, in time to act</small>
        </li>
      </ol>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="row between pref">
        <div>
          <b>Cover from this account</b>
          <div className="muted small">
            Only the missing amount is asked for, and never more than the account holds.
          </div>
        </div>
        <select
          aria-label="Account to cover bills from"
          value={s.accountId ?? ''}
          disabled={busy}
          onChange={(e) => save(e.target.value ? { accountId: e.target.value } : { accountId: null, enabled: false })}
        >
          <option value="">Choose an account…</option>
          {data.accounts.map((a: any) => (
            <option key={a.id} value={a.id}>
              {a.name} · {money(a.balance)}
            </option>
          ))}
        </select>
      </div>
      <div className="row between pref">
        <div>
          <b>Cover bills automatically</b>
          <div className="muted small">
            {s.enabled
              ? 'On: a bill that does not fit is covered without asking.'
              : 'Off: you get a push message when a bill does not fit.'}
          </div>
        </div>
        <button
          className={`switch ${s.enabled ? 'on' : ''}`}
          role="switch"
          aria-checked={s.enabled}
          aria-label="Cover bills automatically"
          disabled={busy}
          onClick={() => save({ enabled: !s.enabled })}
        >
          <i />
        </button>
      </div>
      <div className="row between pref">
        <div>
          <b>How far ahead</b>
          <div className="muted small">A transfer between banks can take a day or two.</div>
        </div>
        <select
          aria-label="Days ahead"
          value={s.leadDays}
          disabled={busy}
          onChange={(e) => save({ leadDays: Number(e.target.value) })}
        >
          {Array.from({ length: data.leadDays.max - data.leadDays.min + 1 }, (_, i) => i + data.leadDays.min).map(
            (n) => (
              <option key={n} value={n}>
                {n === 0 ? 'On the day itself' : `${n} day${n > 1 ? 's' : ''} before`}
              </option>
            ),
          )}
        </select>
      </div>
      <h3>The next {data.previewDays} days</h3>
      {upcoming.length ? (
        <div className="cover-list">
          {upcoming.map((r, i) => (
            <CoverItem key={i} r={r} />
          ))}
        </div>
      ) : (
        <p className="muted">Every expected payment fits ✌️</p>
      )}
      {recent.length > 0 && (
        <>
          <h3>What happened</h3>
          <Counts c={data.counts} />
          <div className="cover-list">
            {recent.map((r, i) => (
              <CoverItem key={i} r={r} />
            ))}
          </div>
        </>
      )}
      <p className="muted small">
        Want a heads-up when this happens often? A nudge rule can count it: the calculation block "Bills that did not
        fit" gives the number in a period.
      </p>
    </section>
  );
}

const closedKey = 'push-closed';
const closedIds = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(closedKey) ?? '[]');
  } catch {
    return [];
  }
};

/**
 * Push messages, shown the way a phone shows them. There is no push service behind it: the app
 * publishes the request, and this stands in for the device until one is connected.
 */
export function PushToasts({ items }: { items: NudgeView[] }) {
  const [closed, setClosed] = useState(closedIds);
  const open = items
    .filter((n) => n.channel === 'push' && n.state === 'delivered' && !closed.includes(n.id))
    .slice(0, 3);
  if (!open.length) return null;
  const close = (id: string) => {
    const next = [...closed, id].slice(-200);
    localStorage.setItem(closedKey, JSON.stringify(next));
    setClosed(next);
  };
  return (
    <div className="push-stack" role="region" aria-label="Push messages">
      {open.map((n) => (
        <div className="push" role="alert" key={n.id} data-push>
          <span className="push-app">
            <Logo size={38} />
          </span>
          <div>
            <div className="push-head">
              <span>PFM</span>
              <span>push message · now</span>
            </div>
            <a
              className="plain"
              href={n.actions?.[0] ? nudgeHref(n.actions[0]) : '#nudges'}
              onClick={() => {
                close(n.id);
                if (n.actions?.[0]) noteActed(n.id);
              }}
            >
              <b>{n.title}</b>
              <p>{n.body}</p>
            </a>
          </div>
          <button className="block-x" title="Close" aria-label="Close this message" onClick={() => close(n.id)}>
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
