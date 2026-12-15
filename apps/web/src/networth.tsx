import { useState } from 'react';
import type { NetWorthAnswer, WorthLine } from '@patpfm/api-contract';
import { api, day, money0 } from './api';
import { useAction, useData } from './usedata';

type Side = 'asset' | 'debt';
const euros = (v: string) => Math.round(Number(String(v).replace(',', '.')) * 100);
/** What the app sees itself, in a word, where the name alone does not say it. */
const KIND: Record<string, string> = {
  payment: 'payment account',
  savings: 'savings',
  cash: 'cash',
  investments: 'investments',
  home: 'your home',
  crypto: 'crypto',
  vehicle: 'vehicle',
  study: 'study debt',
  pay_later: 'pay later',
  credit_card: 'credit card',
  family: 'family or friends',
  mortgage: 'on your home',
  personal: 'loan',
  revolving: 'revolving credit',
  energy: 'energy-saving loan',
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
        Name
        <input
          value={name}
          maxLength={60}
          autoFocus
          placeholder={side === 'asset' ? 'Bitcoin' : 'DUO'}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        It is
        <select
          value={`${side}:${type}`}
          onChange={(e) => {
            const [s, k] = e.target.value.split(':');
            setSide(s as Side);
            setType(k);
          }}
        >
          <optgroup label="Something you own">
            {types.asset.map((t) => (
              <option key={t.type} value={`asset:${t.type}`}>
                {t.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="Something you owe">
            {types.debt.map((t) => (
              <option key={t.type} value={`debt:${t.type}`}>
                {t.label}
              </option>
            ))}
          </optgroup>
        </select>
      </label>
      <label>
        {side === 'asset' ? 'Worth now in €' : 'Still to pay in €'}
        <input inputMode="decimal" value={amount} placeholder="0" onChange={(e) => setAmount(e.target.value)} />
      </label>
      <div className="row">
        <button className="primary" disabled={!name.trim() || !(cents > 0)}>
          {item ? 'Save' : 'Add it'}
        </button>
        <button type="button" className="link" onClick={cancel}>
          Cancel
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
          {side === 'asset' ? 'Nothing the app knows of yet.' : 'Nothing the app knows of. Good, if that is right.'}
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
                      Change
                    </button>{' '}
                    <button
                      className="link"
                      onClick={() =>
                        confirm(`Remove ${l.name} from this list?`) &&
                        run(api(`/net-worth/items/${l.id}`, { method: 'DELETE' }))
                      }
                    >
                      Remove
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
  return (
    <section className="card" id="picture-worth" data-net-worth>
      <h2>What you own and what you owe</h2>
      <p className="worth-net">
        <b>{money0(data.net)}</b>{' '}
        <span className="muted">
          {data.totalDebts > 0
            ? `is what you own minus what you owe: ${money0(data.totalAssets)} − ${money0(data.totalDebts)}`
            : 'is what you own; the app knows of nothing you owe'}
        </span>
      </p>
      <div className="grid2">
        {column('asset', 'You own', data.assets, data.totalAssets)}
        {column('debt', 'You owe', data.debts, data.totalDebts)}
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
          <button onClick={() => setForm({ side: 'asset' })}>Add something the app cannot see</button>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      <p className="muted small">
        The app sees your accounts, and the investments, home, mortgage and loans you set up in it. Crypto, savings or
        investments elsewhere, a car, study debt or pay-later you add yourself, with what it is worth or what is left to
        pay. Change the figure when it changes: it is a snapshot, not a valuation.
      </p>
    </section>
  );
}
