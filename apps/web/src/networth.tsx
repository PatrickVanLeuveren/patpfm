import { useState, type ReactNode } from 'react';
import type { NetWorthAnswer, WorthLine } from '@patpfm/api-contract';
import { api, day, money0 } from './api';
import { rich, t } from './i18n';
import { useAction, useData } from './usedata';

type Side = 'asset' | 'debt';
const euros = (v: string) => Math.round(Number(String(v).replace(',', '.')) * 100);
/** What the app sees itself, in a word, where the name alone does not say it. */
const KIND: Record<string, string> = {
  payment: t('payment account'),
  savings: t('savings'),
  cash: t('cash'),
  investments: t('investments'),
  home: t('your home'),
  crypto: t('crypto'),
  vehicle: t('vehicle'),
  study: t('study debt'),
  pay_later: t('pay later'),
  credit_card: t('credit card'),
  family: t('family or friends'),
  mortgage: t('on your home'),
  personal: t('loan'),
  revolving: t('revolving credit'),
  energy: t('energy-saving loan'),
};

/** The form for something the app cannot see: to add it, or to change the one there is. */
function ItemForm({
  types,
  item,
  side: startSide,
  done,
  cancel,
}: {
  types: NetWorthAnswer['types'];
  item?: WorthLine;
  side: Side;
  done: () => void;
  cancel: () => void;
}) {
  const [side, setSide] = useState<Side>(startSide);
  const [type, setType] = useState(item?.type ?? types[startSide][0].type);
  const [name, setName] = useState(item?.name ?? '');
  const [amount, setAmount] = useState(item ? String(item.amount / 100) : '');
  const [error, setError] = useState('');
  const cents = euros(amount || '0');
  const save = () =>
    api(item ? `/net-worth/items/${item.id}` : '/net-worth/items', {
      method: item ? 'PUT' : 'POST',
      body: { side, type, name, amount: cents },
    })
      .then(done)
      .catch((e: Error) => setError(e.message));
  return (
    <form
      className="trip-form worth-form"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label>
        {t('Name')}
        <input
          value={name}
          maxLength={60}
          autoFocus
          placeholder={side === 'asset' ? t('Bitcoin') : t('DUO')}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        {t('It is')}
        <select
          value={`${side}:${type}`}
          onChange={(e) => {
            const [s, k] = e.target.value.split(':');
            setSide(s as Side);
            setType(k);
          }}
        >
          <optgroup label={t('Something you own')}>
            {types.asset.map((x) => (
              <option key={x.type} value={`asset:${x.type}`}>
                {x.label}
              </option>
            ))}
          </optgroup>
          <optgroup label={t('Something you owe')}>
            {types.debt.map((x) => (
              <option key={x.type} value={`debt:${x.type}`}>
                {x.label}
              </option>
            ))}
          </optgroup>
        </select>
      </label>
      <label>
        {side === 'asset' ? t('Worth now in €') : t('Still to pay in €')}
        <input inputMode="decimal" value={amount} placeholder="0" onChange={(e) => setAmount(e.target.value)} />
      </label>
      <div className="row">
        <button className="primary" disabled={!name.trim() || !(cents > 0)}>
          {item ? t('Save') : t('Add it')}
        </button>
        <button type="button" className="link" onClick={cancel}>
          {t('Cancel')}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

/**
 * What you own and what you owe, on Picture: the accounts, investments, home, mortgage and loans the
 * app knows, with what the user adds for everything it cannot see, and the difference.
 */
export function NetWorthCard() {
  const { data, reload } = useData<NetWorthAnswer>('/net-worth');
  const { error, run } = useAction(reload);
  const [form, setForm] = useState<{ side: Side; item?: WorthLine } | null>(null);
  if (!data) return null;
  const column = (side: Side, title: string, lines: WorthLine[], total: number) => (
    <div data-worth-side={side}>
      <h3>
        {title} <span className="worth-total">{money0(total)}</span>
      </h3>
      {lines.length === 0 && (
        <p className="muted small">
          {side === 'asset'
            ? t('Nothing the app knows of yet.')
            : t('Nothing the app knows of. Good, if that is right.')}
        </p>
      )}
      <ul className="trips">
        {lines.map((l, i) => (
          <li key={l.id ?? `${l.source}-${i}`} className="trip-line" data-worth-line={l.source}>
            <span>
              {l.link ? (
                <a className="plain" href={`#${l.link}`}>
                  {l.name} ›
                </a>
              ) : (
                l.name
              )}
              <br />
              <span className="muted small">
                {[KIND[l.type], l.note, l.valuedOn && `${day(l.valuedOn)} ${l.valuedOn.slice(0, 4)}`]
                  .filter(Boolean)
                  .join(' · ')}
                {l.id && (
                  <>
                    {' · '}
                    <button className="link" onClick={() => setForm({ side, item: l })}>
                      {t('Change')}
                    </button>{' '}
                    <button
                      className="link"
                      onClick={() =>
                        confirm(t('Remove {name} from this list?', { name: l.name })) &&
                        run(api(`/net-worth/items/${l.id}`, { method: 'DELETE' }))
                      }
                    >
                      {t('Remove')}
                    </button>
                  </>
                )}
              </span>
            </span>
            <b>{money0(l.amount)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
  const netParts = {
    b: (text: ReactNode) => <b>{text}</b>,
    span: (text: ReactNode) => <span className="muted">{text}</span>,
    net: money0(data.net),
  };
  return (
    <section className="card" id="picture-worth" data-net-worth>
      <h2>{t('What you own and what you owe')}</h2>
      <p className="worth-net">
        {data.totalDebts > 0
          ? rich('<b>{net}</b> <span>is what you own minus what you owe: {assets} − {debts}</span>', {
              ...netParts,
              assets: money0(data.totalAssets),
              debts: money0(data.totalDebts),
            })
          : rich('<b>{net}</b> <span>is what you own; the app knows of nothing you owe</span>', netParts)}
      </p>
      <div className="grid2">
        {column('asset', t('You own'), data.assets, data.totalAssets)}
        {column('debt', t('You owe'), data.debts, data.totalDebts)}
      </div>
      {form ? (
        <ItemForm
          key={form.item?.id ?? 'new'}
          types={data.types}
          side={form.side}
          item={form.item}
          cancel={() => setForm(null)}
          done={() => {
            setForm(null);
            reload();
          }}
        />
      ) : (
        <div className="row">
          <button onClick={() => setForm({ side: 'asset' })}>{t('Add something the app cannot see')}</button>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      <p className="muted small">
        {t(
          'The app sees your accounts, and the investments, home, mortgage and loans you set up in it. Crypto, savings or investments elsewhere, a car, study debt or pay-later you add yourself, with what it is worth or what is left to pay. Change the figure when it changes: it is a snapshot, not a valuation.',
        )}
      </p>
    </section>
  );
}
