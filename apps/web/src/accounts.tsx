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

/** Logo, name and IBAN of one account. */
export function AccountLine({ a }: { a: any }) {
  const name = accountName(a);
  return (
    <div className="row account-line">
      <Logo src={a.logoUrl} icon={iconOf(a.type)} />
      <div><b>{name}</b>{name !== a.name && <span className="muted"> · {a.name}</span>}
        <div className="muted small">{iban(a.ref)}{a.source === 'psd2' ? ' · other bank' : ''}</div></div>
    </div>
  );
}

/** All accounts by kind, each with its balance and a total per kind. */
export function AccountList({ accounts }: { accounts: any[] }) {
  return (
    <div className="account-list">
      {ACCOUNT_GROUPS.map(([title, types]) => {
        const rows = accounts.filter((a) => types.includes(a.type));
        if (!rows.length) return null;
        return (
          <div key={title}>
            <div className="row between account-group"><span>{title}</span>{rows.length > 1 && <span className="num">{money(rows.reduce((s, a) => s + Number(a.balance), 0))}</span>}</div>
            {rows.map((a) => (
              <div className="row between account-row" key={a.id}>
                <AccountLine a={a} />
                <div className="right"><b className="num">{money(a.balance)}</b>{a.inFreeToSpend && <div className="muted small">in free to spend</div>}</div>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
