import { money } from './api';
import { Logo } from './merchant';

/** How accounts are grouped wherever they are listed. */
export const ACCOUNT_GROUPS: [string, string[], string][] = [
  ['Payment accounts', ['current'], '🏦'], ['Savings accounts', ['savings'], '🐖'], ['Credit cards', ['credit_card'], '💳'], ['Other', ['cash', 'other'], '💶'],
];
const iconOf = (type: string) => ACCOUNT_GROUPS.find((g) => g[1].includes(type))?.[2] ?? '🏦';

/** An account at another bank goes by its brand name; an internal one by the alias the user gave it. */
export const accountName = (a: any): string => (a.source === 'psd2' && a.brandName ? a.brandName : a.name);
/** IBANs in groups of four; other references as they are. */
export const iban = (ref: string) => (/^[A-Z]{2}\d{2}[A-Z0-9]{8,30}$/.test(ref) ? ref.replace(/(.{4})(?=.)/g, '$1 ') : ref);

/** "3 h ago", "yesterday", "4 days ago". */
export function ago(iso: string | null): string {
  if (!iso) return 'never';
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 2) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 60 * 24) return `${Math.round(min / 60)} h ago`;
  const days = Math.round(min / 1440);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
/** Until when the permission to read an account at another bank runs, in words. */
export function consentText(c: any): string {
  if (!c?.consentExpiresAt) return 'Permission: end date unknown';
  if (c.state === 'expired') return `Permission ended ${day(c.consentExpiresAt)}`;
  return `Permission until ${day(c.consentExpiresAt)}${c.state === 'expiring' ? ` (${c.daysLeft === 1 ? '1 day' : `${c.daysLeft} days`} left)` : ''}`;
}

/** Last refresh and permission of an account at another bank, with the actions when `act` is given. */
export function ConnectionInfo({ a, act }: { a: any; act?: (path: 'refresh' | 'consent') => void }) {
  const c = a.connection;
  if (!c) return null;
  return (
    <div className={`conn conn-${c.state}`} data-connection={c.state}>
      <div className="small"><span className="muted">Refreshed {ago(c.refreshedAt)}</span>{act && c.state !== 'expired' && <> · <button className="link" onClick={() => act('refresh')}>Refresh</button></>}</div>
      <div className="small"><span className={c.state === 'ok' ? 'muted' : 'conn-flag'}>{c.state !== 'ok' && c.state !== 'unknown' ? '⚠ ' : ''}{consentText(c)}</span>
        {act ? <> · <button className="link" onClick={() => act('consent')}>Renew</button></> : c.state !== 'ok' && c.state !== 'unknown' && <> · <a href="#preferences">Renew</a></>}</div>
    </div>
  );
}

/** Logo, name and IBAN of one account. */
export function AccountLine({ a }: { a: any }) {
  const name = accountName(a);
  return (
    <div className="row account-line">
      <Logo src={a.logoUrl} icon={iconOf(a.type)} />
      <div><b>{name}</b>{name !== a.name && <span className="muted"> · {a.name}</span>}
        <div className="muted small">{iban(a.ref)}{a.source === 'psd2' ? ' · other bank' : ''}</div><ConnectionInfo a={a} /></div>
    </div>
  );
}

/**
 * All accounts by kind, each with its balance and a total per kind. With `onCount` every account
 * gets a switch for whether it counts in free to spend.
 */
export function AccountList({ accounts, onCount, busy }: { accounts: any[]; onCount?: (a: any, counts: boolean) => void; busy?: string }) {
  return (
    <div className="account-list">
      {ACCOUNT_GROUPS.map(([title, types]) => {
        const rows = accounts.filter((a) => types.includes(a.type));
        if (!rows.length) return null;
        return (
          <div key={title}>
            <div className="row between account-group"><span>{title}</span>{rows.length > 1 && <span className="num">{money(rows.reduce((s, a) => s + Number(a.balance), 0))}</span>}</div>
            {rows.map((a) => (
              <div className={`row between account-row ${onCount ? 'countable' : ''}`} key={a.id}>
                <AccountLine a={a} />
                <div className="right"><b className="num">{money(a.balance)}</b>{!onCount && a.inFreeToSpend && <div className="muted small">in free to spend</div>}
                  {onCount && a.type !== 'credit_card' && <div><a className="small" href={`#pay?from=${a.id}`} data-transfer-from={a.id}>Transfer</a></div>}</div>
                {onCount && (
                  <label className="count-switch small" data-count={a.id}><span className={a.inFreeToSpend ? '' : 'muted'}>{a.inFreeToSpend ? 'in free to spend' : 'not in free to spend'}</span>
                    <button className={`switch mini ${a.inFreeToSpend ? 'on' : ''}`} role="switch" aria-checked={a.inFreeToSpend} disabled={busy === a.id} aria-label={`${accountName(a)} counts in free to spend`} onClick={() => onCount(a, !a.inFreeToSpend)}><i /></button></label>
                )}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
