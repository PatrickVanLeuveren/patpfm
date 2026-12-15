import { useState } from 'react';
import type { NudgeView } from '@patpfm/api-contract';
import { api, day, dayLong, money } from './api';
import { plural, t } from './i18n';
import { noteActed, nudgeHref } from './paylink';
import { useData } from './usedata';
import { Logo } from './logo';

/**
 * Bills that do not fit the balance: what the app did or will do about each, the settings for
 * covering them from another account, and the push message for when that is not possible.
 */

const TRANSFER: Record<string, string> = {
  requested: t('Asked the bank'),
  accepted: t('Bank is on it'),
  executed: t('Moved'),
};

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
    ? {
        ...u,
        from: source,
        state: 'planned',
        label: u.actsOn <= today ? t('Covering now') : t('Covers on {date}', { date: day(u.actsOn) }),
      }
    : { ...u, state: 'open', label: t('Will not fit'), note: u.whyText };
const recentRow = (r: any): Row =>
  r.outcome === 'covered'
    ? { ...r, from: r.fromAccount, state: 'covered', label: TRANSFER[r.transferStatus] ?? t('Covered') }
    : { ...r, state: 'open', label: t('Not covered'), note: r.why };

/** The bill as one bar: what the account holds for it, and the part that comes from elsewhere or is missing. */
function CoverBar({ r }: { r: Row }) {
  const own = Math.max(0, r.amount - r.short);
  const pct = Math.min(96, Math.max(4, (own / r.amount) * 100));
  const rest =
    r.state === 'open'
      ? t('{amount} missing', { amount: money(r.short) })
      : r.from
        ? t('{amount} from {account}', { amount: money(r.short), account: r.from })
        : t('{amount} from another account', { amount: money(r.short) });
  const inAccount = t('{amount} in {account}', { amount: money(own), account: r.account });
  return (
    <div className="cover-bar-wrap">
      <div className="cover-bar" role="img" aria-label={`${money(r.amount)}: ${inAccount}, ${rest}`}>
        {own > 0 && <span className="own" style={{ width: `${pct}%` }} />}
        <span className={r.state === 'open' ? 'missing' : 'moved'} style={{ width: `${own > 0 ? 100 - pct : 100}%` }} />
      </div>
      <div className="cover-key small">
        {own > 0 && (
          <span>
            <i className="own" />
            {inAccount}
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
          {t('{amount} due {date}', { amount: money(r.amount), date: dayLong(r.date) })}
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
        <span className="muted small">{t('covered')}</span>
      </div>
      <div>
        <b>{c.notCovered}</b>
        <span className="muted small">{t('not covered')}</span>
      </div>
      <div>
        <b>{money(c.moved)}</b>
        <span className="muted small">{t('moved for you')}</span>
      </div>
      <span className="muted small">{t('last 90 days')}</span>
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
        <h2>{open ? plural(open, '{n} bill will not fit', '{n} bills will not fit') : t('Your bills are covered')}</h2>
        <a href="#preferences">{t('More settings ›')}</a>
      </div>
      <p className="muted">
        {open
          ? t('A payment ahead is larger than what will be in the account it is taken from.')
          : data.settings.account?.name
            ? t('Money from {account} makes up the difference, so every payment can go through.', {
                account: data.settings.account.name,
              })
            : t('Money from another account makes up the difference, so every payment can go through.')}
      </p>
      <div className="cover-quick" data-cover-quick>
        <label>
          <span>{t('Cover from')}</span>
          <select
            aria-label={t('Account to cover bills from')}
            value={s.accountId ?? ''}
            disabled={busy}
            onChange={(e) => save(e.target.value ? { accountId: e.target.value } : { accountId: null, enabled: false })}
          >
            <option value="">{t('Choose an account…')}</option>
            {data.accounts.map((a: any) => (
              <option key={a.id} value={a.id}>
                {a.name} · {money(a.balance)}
              </option>
            ))}
          </select>
        </label>
        <label className="cover-quick-switch">
          <span>{s.enabled ? t('Covering automatically') : t('Cover automatically')}</span>
          <button
            className={`switch ${s.enabled ? 'on' : ''}`}
            role="switch"
            aria-checked={s.enabled}
            aria-label={t('Cover bills automatically')}
            disabled={busy}
            onClick={() => save({ enabled: !s.enabled })}
          >
            <i />
          </button>
        </label>
        {!s.enabled && (
          <span className="muted small cover-quick-note">
            {s.accountId
              ? t('Off: you get a push message when a bill does not fit.')
              : t('Choose the account to take the missing amount from, then switch it on.')}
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
      {rows.length > 4 && <p className="muted small">{t('and {n} more under Preferences', { n: rows.length - 4 })}</p>}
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
      <h2>{t("Cover bills that don't fit")}</h2>
      <p className="muted small">
        {t(
          'When an expected payment is larger than what is in the account it is taken from, the app can ask your bank to move the missing amount from an account you choose. The app does not move money itself: it sends the request and follows what the bank does with it.',
        )}
      </p>
      <ol className="cover-flow" aria-label={t('How it works')}>
        <li>
          <span aria-hidden="true">🔮</span>
          <b>{t("A bill won't fit")}</b>
          <small>
            {s.leadDays === 0 ? t('seen on the day') : plural(s.leadDays, 'seen {n} day ahead', 'seen {n} days ahead')}
          </small>
        </li>
        <li>
          <span aria-hidden="true">📨</span>
          <b>{t('Transfer is requested')}</b>
          <small>{t('only what is missing')}</small>
        </li>
        <li>
          <span aria-hidden="true">🔔</span>
          <b>{t('You get a nudge')}</b>
          <small>{t('nothing to do')}</small>
        </li>
        <li className="alt">
          <span aria-hidden="true">📲</span>
          <b>{t('Not possible?')}</b>
          <small>{t('a push message, in time to act')}</small>
        </li>
      </ol>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="row between pref">
        <div>
          <b>{t('Cover from this account')}</b>
          <div className="muted small">
            {t('Only the missing amount is asked for, and never more than the account holds.')}
          </div>
        </div>
        <select
          aria-label={t('Account to cover bills from')}
          value={s.accountId ?? ''}
          disabled={busy}
          onChange={(e) => save(e.target.value ? { accountId: e.target.value } : { accountId: null, enabled: false })}
        >
          <option value="">{t('Choose an account…')}</option>
          {data.accounts.map((a: any) => (
            <option key={a.id} value={a.id}>
              {a.name} · {money(a.balance)}
            </option>
          ))}
        </select>
      </div>
      <div className="row between pref">
        <div>
          <b>{t('Cover bills automatically')}</b>
          <div className="muted small">
            {s.enabled
              ? t('On: a bill that does not fit is covered without asking.')
              : t('Off: you get a push message when a bill does not fit.')}
          </div>
        </div>
        <button
          className={`switch ${s.enabled ? 'on' : ''}`}
          role="switch"
          aria-checked={s.enabled}
          aria-label={t('Cover bills automatically')}
          disabled={busy}
          onClick={() => save({ enabled: !s.enabled })}
        >
          <i />
        </button>
      </div>
      <div className="row between pref">
        <div>
          <b>{t('How far ahead')}</b>
          <div className="muted small">{t('A transfer between banks can take a day or two.')}</div>
        </div>
        <select
          aria-label={t('Days ahead')}
          value={s.leadDays}
          disabled={busy}
          onChange={(e) => save({ leadDays: Number(e.target.value) })}
        >
          {Array.from({ length: data.leadDays.max - data.leadDays.min + 1 }, (_, i) => i + data.leadDays.min).map(
            (n) => (
              <option key={n} value={n}>
                {n === 0 ? t('On the day itself') : plural(n, '{n} day before', '{n} days before')}
              </option>
            ),
          )}
        </select>
      </div>
      <h3>{t('The next {n} days', { n: data.previewDays })}</h3>
      {upcoming.length ? (
        <div className="cover-list">
          {upcoming.map((r, i) => (
            <CoverItem key={i} r={r} />
          ))}
        </div>
      ) : (
        <p className="muted">{t('Every expected payment fits ✌️')}</p>
      )}
      {recent.length > 0 && (
        <>
          <h3>{t('What happened')}</h3>
          <Counts c={data.counts} />
          <div className="cover-list">
            {recent.map((r, i) => (
              <CoverItem key={i} r={r} />
            ))}
          </div>
        </>
      )}
      <p className="muted small">
        {t(
          'Want a heads-up when this happens often? A nudge rule can count it: the calculation block "Bills that did not fit" gives the number in a period.',
        )}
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
    <div className="push-stack" role="region" aria-label={t('Push messages')}>
      {open.map((n) => (
        <div className="push" role="alert" key={n.id} data-push>
          <span className="push-app">
            <Logo size={38} />
          </span>
          <div>
            <div className="push-head">
              <span>{t('PFM')}</span>
              <span>{t('push message · now')}</span>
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
          <button
            className="block-x"
            title={t('Close')}
            aria-label={t('Close this message')}
            onClick={() => close(n.id)}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
