import { useState } from 'react';
import { api, money } from './api';
import { locale, plural, t } from './i18n';
import { sampleIban } from './iban';
import { Logo } from './merchant';
import { useAction, useData } from './usedata';

/** How accounts are grouped wherever they are listed. */
export const ACCOUNT_GROUPS: [string, string[], string][] = [
  [t('Payment accounts'), ['current'], '🏦'],
  [t('Savings accounts'), ['savings'], '🐖'],
  [t('Credit cards'), ['credit_card'], '💳'],
  [t('Other'), ['cash', 'other'], '💶'],
];
const iconOf = (type: string) => ACCOUNT_GROUPS.find((g) => g[1].includes(type))?.[2] ?? '🏦';

/** An account at another bank goes by its brand name; an internal one by the alias the user gave it. */
export const accountName = (a: any): string => (a.source === 'psd2' && a.brandName ? a.brandName : a.name);
/** IBANs in groups of four; other references as they are. */
export const iban = (ref: string) =>
  /^[A-Z]{2}\d{2}[A-Z0-9]{8,30}$/.test(ref) ? ref.replace(/(.{4})(?=.)/g, '$1 ') : ref;

/** "3 h ago", "yesterday", "4 days ago". */
export function ago(iso: string | null): string {
  if (!iso) return t('never');
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 2) return t('just now');
  if (min < 60) return t('{n} min ago', { n: min });
  if (min < 60 * 24) return t('{n} h ago', { n: Math.round(min / 60) });
  const days = Math.round(min / 1440);
  return days === 1 ? t('yesterday') : t('{n} days ago', { n: days });
}
const day = (iso: string) =>
  new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
/** Until when the permission to read an account at another bank runs, in words. */
export function consentText(c: any): string {
  if (!c?.consentExpiresAt) return t('Permission: end date unknown');
  const date = day(c.consentExpiresAt);
  if (c.state === 'expired') return t('Permission ended {date}', { date });
  if (c.state !== 'expiring') return t('Permission until {date}', { date });
  return plural(c.daysLeft, 'Permission until {date} (1 day left)', 'Permission until {date} ({n} days left)', {
    date,
  });
}

/** Last refresh and permission of an account at another bank, with the actions when `act` is given. */
export function ConnectionInfo({ a, act }: { a: any; act?: (path: 'refresh' | 'consent') => void }) {
  const c = a.connection;
  if (!c) return null;
  return (
    <div className={`conn conn-${c.state}`} data-connection={c.state}>
      <div className="small">
        <span className="muted">{t('Refreshed {when}', { when: ago(c.refreshedAt) })}</span>
        {act && c.state !== 'expired' && (
          <>
            {' '}
            ·{' '}
            <button className="link" onClick={() => act('refresh')}>
              {t('Refresh')}
            </button>
          </>
        )}
      </div>
      <div className="small">
        <span className={c.state === 'ok' ? 'muted' : 'conn-flag'}>
          {c.state !== 'ok' && c.state !== 'unknown' ? '⚠ ' : ''}
          {consentText(c)}
        </span>
        {act ? (
          <>
            {' '}
            ·{' '}
            <button className="link" onClick={() => act('consent')}>
              {t('Renew')}
            </button>
          </>
        ) : (
          c.state !== 'ok' &&
          c.state !== 'unknown' && (
            <>
              {' '}
              · <a href="#preferences">{t('Renew')}</a>
            </>
          )
        )}
      </div>
    </div>
  );
}

/** Logo, name and IBAN of one account. */
export function AccountLine({ a }: { a: any }) {
  const name = accountName(a);
  return (
    <div className="row account-line">
      <Logo src={a.logoUrl} icon={iconOf(a.type)} />
      <div>
        <b>{name}</b>
        {name !== a.name && <span className="muted"> · {a.name}</span>}
        <div className="muted small">
          {iban(a.ref)}
          {a.source === 'psd2' ? ` · ${t('other bank')}` : ''}
        </div>
        <ConnectionInfo a={a} />
      </div>
    </div>
  );
}

/**
 * All accounts by kind, each with its balance and a total per kind. With `onCount` every account
 * gets a switch for whether it counts in free to spend.
 */
export function AccountList({
  accounts,
  onCount,
  busy,
}: {
  accounts: any[];
  onCount?: (a: any, counts: boolean) => void;
  busy?: string;
}) {
  return (
    <div className="account-list">
      {ACCOUNT_GROUPS.map(([title, types]) => {
        const rows = accounts.filter((a) => types.includes(a.type));
        if (!rows.length) return null;
        return (
          <div key={title}>
            <div className="row between account-group">
              <span>{title}</span>
              {rows.length > 1 && <span className="num">{money(rows.reduce((s, a) => s + Number(a.balance), 0))}</span>}
            </div>
            {rows.map((a) => (
              <div className={`row between account-row ${onCount ? 'countable' : ''}`} key={a.id}>
                <AccountLine a={a} />
                <div className="right">
                  <b className="num">{money(a.balance)}</b>
                  {!onCount && a.inFreeToSpend && <div className="muted small">{t('in free to spend')}</div>}
                  {onCount && a.type !== 'credit_card' && (
                    <div>
                      <a className="small" href={`#pay?from=${a.id}`} data-transfer-from={a.id}>
                        {t('Transfer')}
                      </a>
                    </div>
                  )}
                </div>
                {onCount && (
                  <label className="count-switch small" data-count={a.id}>
                    <span className={a.inFreeToSpend ? '' : 'muted'}>
                      {a.inFreeToSpend ? t('in free to spend') : t('not in free to spend')}
                    </span>
                    <button
                      className={`switch mini ${a.inFreeToSpend ? 'on' : ''}`}
                      role="switch"
                      aria-checked={a.inFreeToSpend}
                      disabled={busy === a.id}
                      aria-label={t('{account} counts in free to spend', { account: accountName(a) })}
                      onClick={() => onCount(a, !a.inFreeToSpend)}
                    >
                      <i />
                    </button>
                  </label>
                )}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

const TYPES: Record<string, string> = {
  current: t('Current account'),
  savings: t('Savings'),
  credit_card: t('Credit card'),
  cash: t('Cash'),
  other: t('Other'),
};
const euros = (v: string) => Math.round(Number(v.replace(',', '.')) * 100);

/** Your own accounts, to add, rename, retype and connect: under Preferences. */
export function Accounts() {
  const { data, error, reload } = useData<any[]>('/accounts');
  const [note, setNote] = useState('');
  const act = useAction(reload);
  const [form, setForm] = useState<any>(null);
  if (!data) return <p className={error ? 'error' : 'muted'}>{error ?? t('Loading…')}</p>;
  const patch = (id: string, body: any) => act.run(api(`/accounts/${id}`, { method: 'PATCH', body }));
  const connect = (a: any, path: 'refresh' | 'consent') => {
    setNote('');
    act.run(
      api(`/accounts/${a.id}/${path}`, { method: 'POST' }).then((r: any) => {
        const account = a.brandName ?? a.name;
        if (path === 'consent') return setNote(t('Permission for {account} renewed for 180 days.', { account }));
        const refreshed = r.transactions
          ? plural(
              r.transactions,
              '{account} refreshed: {n} new transaction.',
              '{account} refreshed: {n} new transactions.',
              { account },
            )
          : t('{account} refreshed: nothing new.', { account });
        setNote(r.emulated ? refreshed : [refreshed, t('New transactions follow through the feed.')].join(' '));
      }),
    );
  };
  const add = async () => {
    if (
      await act.run(
        api('/accounts', {
          method: 'POST',
          body: {
            name: form.name,
            ref: form.ref,
            type: form.type,
            balance: euros(form.balance || '0'),
            source: form.source,
            brandName: form.brand,
            logoUrl: form.logo,
          },
        }),
      )
    )
      setForm(null);
  };
  return (
    <section className="card" id="preferences-accounts">
      <div className="row between">
        <h2>{t('Accounts')}</h2>
        {!form && (
          <button
            onClick={() =>
              setForm({ name: '', ref: '', type: 'current', balance: '', source: 'internal', brand: '', logo: '' })
            }
          >
            {t('+ Add account')}
          </button>
        )}
      </div>
      <p className="muted small">
        {t(
          'Payment accounts, savings accounts and credit cards, held here or at another bank (PSD2). An account at another bank is shown under its brand name, your own under the name you give it. For those you see when it was last refreshed and until when the permission to read it runs (180 days at a time). Uploads find an account by its number. "Counts for free to spend" decides whether its balance and payments are part of your free-to-spend amount.',
        )}
      </p>
      {form && (
        <div className="row form-row">
          <input
            placeholder={t('Name (your alias)')}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <input
            placeholder={t('Account number (IBAN)')}
            value={form.ref}
            onChange={(e) => setForm({ ...form, ref: e.target.value })}
          />
          <button
            type="button"
            className="link small"
            data-sample-iban
            title={t(
              'A made-up but valid account number (bank code DEMO); payments from it are answered by the stand-in bank',
            )}
            onClick={() => setForm({ ...form, ref: sampleIban().replace(/\s/g, '') })}
          >
            {t('Example IBAN')}
          </button>
          <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
            {Object.entries(TYPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            value={form.source}
            onChange={(e) => setForm({ ...form, source: e.target.value })}
            aria-label={t('Held at')}
          >
            <option value="internal">{t('Held here')}</option>
            <option value="psd2">{t('Other bank (PSD2)')}</option>
          </select>
          <input
            placeholder={t('Brand name, e.g. the bank')}
            value={form.brand}
            onChange={(e) => setForm({ ...form, brand: e.target.value })}
          />
          <input
            placeholder={t('Logo address (https), optional')}
            value={form.logo}
            onChange={(e) => setForm({ ...form, logo: e.target.value })}
          />
          <input
            placeholder={t('Balance in €')}
            inputMode="decimal"
            value={form.balance}
            onChange={(e) => setForm({ ...form, balance: e.target.value })}
          />
          <button
            className="primary"
            disabled={!form.name.trim() || !form.ref.trim() || Number.isNaN(euros(form.balance || '0'))}
            onClick={add}
          >
            {t('Add')}
          </button>
          <button onClick={() => setForm(null)}>{t('Cancel')}</button>
        </div>
      )}
      {act.error && <p className="error">{act.error}</p>}
      {note && !act.error && (
        <p className="muted small" role="status">
          {note}
        </p>
      )}
      <table className="tx admin labelled">
        <thead>
          <tr>
            <th>{t('Name')}</th>
            <th>{t('Brand and logo')}</th>
            <th>{t('Kind')}</th>
            <th>{t('Held at')}</th>
            <th className="num">{t('Balance')}</th>
            <th>{t('Counts for free to spend')}</th>
            <th className="num">{t('Transactions')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {data.map((a) => (
            <tr key={a.id} className={a.status === 'archived' ? 'off' : ''}>
              <td>
                <div className="row nowrap">
                  <Logo src={a.logoUrl} icon={a.type === 'savings' ? '🐖' : a.type === 'credit_card' ? '💳' : '🏦'} />
                  <div className="grow">
                    <input
                      className="bare"
                      aria-label={t('Name')}
                      defaultValue={a.name}
                      onBlur={(e) =>
                        e.target.value.trim() && e.target.value !== a.name && patch(a.id, { name: e.target.value })
                      }
                    />
                    <div className="muted small nowrap">{iban(a.ref)}</div>
                  </div>
                </div>
              </td>
              <td data-label={t('Brand and logo')}>
                <div className="stack">
                  <input
                    className="bare"
                    aria-label={t('Brand name')}
                    placeholder={t('Brand name')}
                    key={`b${a.brandName}`}
                    defaultValue={a.brandName ?? ''}
                    onBlur={(e) =>
                      e.target.value.trim() !== (a.brandName ?? '') && patch(a.id, { brandName: e.target.value })
                    }
                  />
                  <input
                    className="bare small"
                    aria-label={t('Logo address')}
                    placeholder={t('Logo address (https)')}
                    key={`l${a.logoUrl}`}
                    defaultValue={a.logoUrl ?? ''}
                    onBlur={(e) =>
                      e.target.value.trim() !== (a.logoUrl ?? '') && patch(a.id, { logoUrl: e.target.value.trim() })
                    }
                  />
                </div>
              </td>
              <td data-label={t('Kind')}>
                <select value={a.type} onChange={(e) => patch(a.id, { type: e.target.value })}>
                  {Object.entries(TYPES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </td>
              <td data-label={t('Held at')}>
                <select value={a.source} onChange={(e) => patch(a.id, { source: e.target.value })}>
                  <option value="internal">{t('Here')}</option>
                  <option value="psd2">{t('Other bank (PSD2)')}</option>
                </select>
                {a.connection && <ConnectionInfo a={a} act={(p) => connect(a, p)} />}
              </td>
              <td data-label={t('Balance in €')} className="num">
                <input
                  className="bare num"
                  key={a.balance}
                  defaultValue={(a.balance / 100).toFixed(2)}
                  title={money(a.balance)}
                  onBlur={(e) =>
                    !Number.isNaN(euros(e.target.value)) &&
                    euros(e.target.value) !== Number(a.balance) &&
                    patch(a.id, { balance: euros(e.target.value) })
                  }
                />
              </td>
              <td data-label={t('Counts for free to spend')}>
                <button
                  className={`switch ${a.inFreeToSpend ? 'on' : ''}`}
                  role="switch"
                  aria-checked={a.inFreeToSpend}
                  onClick={() => patch(a.id, { inFreeToSpend: !a.inFreeToSpend })}
                >
                  <i />
                </button>
              </td>
              <td data-label={t('Transactions')} className="num">
                <a href="#transactions">{a.transactions}</a>
              </td>
              <td className="num">
                <button
                  className="link"
                  onClick={() => patch(a.id, { status: a.status === 'active' ? 'archived' : 'active' })}
                >
                  {a.status === 'active' ? t('Archive') : t('Restore')}
                </button>
              </td>
            </tr>
          ))}
          {!data.length && (
            <tr>
              <td colSpan={8} className="muted">
                {t(
                  'No accounts yet. Add one, or upload transactions: unknown account numbers are added by themselves.',
                )}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}
