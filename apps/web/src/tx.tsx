import { useState } from 'react';
import { api, categoryChoices, day, dayLong, money } from './api';
import { useData } from './usedata';
import { Logo, MerchantCard } from './merchant';
import { payLink } from './paylink';
import { PartsCard } from './parts';
import { ReceiptCard } from './receipt';
import { SplitCard } from './split';

const who = (t: any) => (t.merchant === 'Unknown' ? (t.counterparty ?? t.description) : t.merchant);
export const Amt = ({ v }: { v: number }) => (
  <span className={v > 0 ? 'pos' : ''}>
    {v > 0 ? '+' : ''}
    {money(v)}
  </span>
);
export const TagChips = ({ tags }: { tags: string[] }) => (
  <>
    {tags.map((t) => (
      <a
        key={t}
        className="tag hash"
        href={`#transactions?tag=${encodeURIComponent(t)}`}
        onClick={(e) => e.stopPropagation()}
      >
        #{t}
      </a>
    ))}
  </>
);

/** The transactions behind a number: a category, a merchant or a tag in a period. */
export function TxTable({ title, query }: { title: string; query: string }) {
  const { data, error } = useData<any>(`/transactions?limit=25&${query}`);
  return (
    <section className="card">
      <div className="row between">
        <h2>{title}</h2>
        {data && (
          <a href={`#transactions?${query}`}>{data.total > 25 ? `All ${data.total} ›` : 'Open in Transactions ›'}</a>
        )}
      </div>
      {!data ? (
        <p className={error ? 'error' : 'muted'}>{error ?? 'Loading…'}</p>
      ) : !data.items.length ? (
        <p className="muted">No transactions here.</p>
      ) : (
        <table className="tx">
          <tbody>
            {data.items.map((t: any) => (
              <tr key={t.id} className="click" onClick={() => (location.hash = `transactions/${t.id}`)}>
                <td className="ava-cell">
                  <Logo src={t.logo} icon={t.icon} />
                </td>
                <td>
                  <span className="muted small nowrap">{day(t.date)} · </span>
                  <b>{who(t)}</b> <TagChips tags={t.tags} />
                  <div className="muted small">
                    {t.category}
                    {t.sharedOut > 0 ? ` · your share ${money(-t.amount - t.sharedOut)}` : ''}
                    {t.splitOut > 0 ? ' · divided over categories' : ''}
                  </div>
                </td>
                <td className="right">
                  <Amt v={t.amount} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** Tags of one transaction: remove with ×, add by typing; existing tags are suggested. */
export function TagEditor({ id, tags, onChange }: { id: string; tags: string[]; onChange: () => void }) {
  const all = useData<any[]>('/tags');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const save = (list: string[]) =>
    api(`/transactions/${id}`, { method: 'PATCH', body: { tags: list } })
      .then(() => {
        setText('');
        setError('');
        onChange();
        all.reload();
      })
      .catch((e) => setError(e.message));
  const add = (t: string) => t.trim() && save([...tags, t.trim()]);
  const suggestions = (all.data ?? [])
    .map((t) => t.tag)
    .filter((t) => !tags.includes(t))
    .slice(0, 8);
  return (
    <div>
      <div className="row">
        {tags.map((t) => (
          <span key={t} className="tag hash big">
            #{t}
            <button className="block-x" title={`Remove ${t}`} onClick={() => save(tags.filter((x) => x !== t))}>
              ×
            </button>
          </span>
        ))}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add(text);
          }}
          className="row"
        >
          <input
            placeholder="Add a tag, e.g. holiday"
            value={text}
            maxLength={30}
            onChange={(e) => setText(e.target.value)}
          />
          <button disabled={!text.trim()}>Add</button>
        </form>
      </div>
      {suggestions.length > 0 && (
        <p className="muted small">
          Used before:{' '}
          {suggestions.map((t) => (
            <button key={t} className="chip pin" onClick={() => add(t)}>
              #{t}
            </button>
          ))}
        </p>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

export function TransactionDetail({ id }: { id: string }) {
  const { data, error, reload } = useData<any>(`/transactions/${id}`);
  const cats = useData<any[]>('/categories');
  const me = useData<any>('/me');
  if (!data) return <p className={error ? 'error' : 'muted'}>{error ?? 'Loading…'}</p>;
  const setCat = (categoryId: string) =>
    api(`/transactions/${id}`, { method: 'PATCH', body: { categoryId } }).then(reload);
  const SOURCE: Record<string, string> = {
    user: 'chosen by you',
    user_rule: 'from your own rule',
    external: 'from the bank',
    system: 'recognised automatically',
    none: 'not recognised',
  };
  const facts: [string, any][] = [
    ['Date', dayLong(data.date)],
    ['Account', `${data.account} · ${data.accountRef}`],
    ['Counterparty', data.counterparty],
    ['Counterparty account', data.counterpartyAccount],
    ['Description', data.description],
    ['Reference', data.externalId],
    ['Status', data.status],
    ['Came in through', data.source],
    ['Received', new Date(data.receivedAt).toLocaleString('en-GB')],
  ];
  return (
    <>
      <div className="page-head">
        <div>
          <a
            href="#transactions"
            onClick={(e) => {
              if (history.length > 1) {
                e.preventDefault();
                history.back();
              }
            }}
          >
            ‹ Back
          </a>
          <h1>{who(data)}</h1>
        </div>
      </div>
      <div className="grid2">
        <section className="card">
          <div className="row">
            <Logo src={data.merchantLogo} icon={data.icon} />
            <div className="hero small">
              <Amt v={data.amount} />
            </div>
          </div>
          {data.internal && (
            <p className="muted">Transfer between your own accounts; not counted as spending or income.</p>
          )}
          <dl className="facts">
            {facts
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
          </dl>
          {!data.internal &&
            data.counterpartyAccount &&
            /^[A-Z]{2}\d\d/.test(data.counterpartyAccount.replace(/\s/g, '')) && (
              <div className="row quick-pay">
                <a
                  className="button primary"
                  data-pay-again
                  href={payLink({
                    from: data.amount < 0 ? data.accountId : undefined,
                    iban: data.counterpartyAccount,
                    name: data.counterparty ?? who(data),
                    amount: data.amount < 0 ? -data.amount : undefined,
                    desc: data.amount < 0 ? data.description : undefined,
                  })}
                >
                  {data.amount < 0 ? 'Pay again' : `Send money to ${data.counterparty ?? who(data)}`}
                </a>
                <span className="muted small">
                  {data.amount < 0
                    ? 'Opens Pay with the same account, amount and description, to check before you send.'
                    : 'Opens Pay with their account number filled in.'}
                </span>
              </div>
            )}
        </section>
        <SplitCard t={data} reload={reload} />
        <PartsCard t={data} cats={cats.data} reload={reload} />
        <ReceiptCard key={id} id={id} has={data.hasReceipt} reload={reload} />
        {!data.internal && <MerchantCard tx={data} canEdit={me.data?.role === 'administrator'} onChange={reload} />}
        <section className="card">
          <h2>Category</h2>
          <select value={data.categoryId} onChange={(e) => setCat(e.target.value)} aria-label="Category">
            {categoryChoices(cats.data, data.categoryId).map((c: any) => (
              <option key={c.id} value={c.id}>
                {c.icon} {c.label}
              </option>
            ))}
          </select>
          <p className="muted small">
            Now: {data.category} ({SOURCE[data.categorySource] ?? data.categorySource}). Changing it updates your
            insights straight away.
          </p>
          <h2>Tags</h2>
          <p className="muted small">
            Your own labels, next to the category: a trip, a project, "work", "shared with Sam".
          </p>
          <TagEditor id={id} tags={data.tags} onChange={reload} />
          {data.seriesId && (
            <>
              <h2>Recurring</h2>
              <p>
                Part of the pattern{' '}
                <a href="#recurring">
                  <b>{data.seriesName}</b>
                </a>
                .
              </p>
            </>
          )}
          {data.similar.length > 0 && (
            <>
              <h2>Earlier at {data.merchant}</h2>
              <table className="tx">
                <tbody>
                  {data.similar.map((s: any) => (
                    <tr key={s.id} className="click" onClick={() => (location.hash = `transactions/${s.id}`)}>
                      <td>{day(s.date)}</td>
                      <td className="right">
                        <Amt v={s.amount} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <a href={`#transactions?merchant=${data.merchantId}`}>All at {data.merchant} ›</a>
            </>
          )}
        </section>
      </div>
    </>
  );
}
