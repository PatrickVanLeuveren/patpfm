import { useState } from 'react';
import { api, categoryChoices, day, dayLong, money } from './api';
import { locale, rich, t } from './i18n';
import { useData } from './usedata';
import { Logo, MerchantCard } from './merchant';
import { payLink } from './paylink';
import { PartsCard } from './parts';
import { ReceiptCard } from './receipt';
import { SplitCard } from './split';

const who = (x: any) => (x.merchant === 'Unknown' ? (x.counterparty ?? x.description) : x.merchant);
export const Amt = ({ v }: { v: number }) => (
  <span className={v > 0 ? 'pos' : ''}>
    {v > 0 ? '+' : ''}
    {money(v)}
  </span>
);
export const TagChips = ({ tags }: { tags: string[] }) => (
  <>
    {tags.map((tag) => (
      <a
        key={tag}
        className="tag hash"
        href={`#transactions?tag=${encodeURIComponent(tag)}`}
        onClick={(e) => e.stopPropagation()}
      >
        #{tag}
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
          <a href={`#transactions?${query}`}>
            {data.total > 25 ? t('All {n} ›', { n: data.total }) : t('Open in Transactions ›')}
          </a>
        )}
      </div>
      {!data ? (
        <p className={error ? 'error' : 'muted'}>{error ?? t('Loading…')}</p>
      ) : !data.items.length ? (
        <p className="muted">{t('No transactions here.')}</p>
      ) : (
        <table className="tx">
          <tbody>
            {data.items.map((x: any) => (
              <tr key={x.id} className="click" onClick={() => (location.hash = `transactions/${x.id}`)}>
                <td className="ava-cell">
                  <Logo src={x.logo} icon={x.icon} />
                </td>
                <td>
                  <span className="muted small nowrap">{day(x.date)} · </span>
                  <b>{who(x)}</b> <TagChips tags={x.tags} />
                  <div className="muted small">
                    {[
                      x.category,
                      x.sharedOut > 0 && t('your share {amount}', { amount: money(-x.amount - x.sharedOut) }),
                      x.splitOut > 0 && t('divided over categories'),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </td>
                <td className="right">
                  <Amt v={x.amount} />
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
  const add = (tag: string) => tag.trim() && save([...tags, tag.trim()]);
  const suggestions = (all.data ?? [])
    .map((x) => x.tag)
    .filter((tag) => !tags.includes(tag))
    .slice(0, 8);
  return (
    <div>
      <div className="row">
        {tags.map((tag) => (
          <span key={tag} className="tag hash big">
            #{tag}
            <button
              className="block-x"
              title={t('Remove {tag}', { tag })}
              onClick={() => save(tags.filter((x) => x !== tag))}
            >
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
            placeholder={t('Add a tag, e.g. holiday')}
            value={text}
            maxLength={30}
            onChange={(e) => setText(e.target.value)}
          />
          <button disabled={!text.trim()}>{t('Add')}</button>
        </form>
      </div>
      {suggestions.length > 0 && (
        <p className="muted small">
          {t('Used before:')}{' '}
          {suggestions.map((tag) => (
            <button key={tag} className="chip pin" onClick={() => add(tag)}>
              #{tag}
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
  if (!data) return <p className={error ? 'error' : 'muted'}>{error ?? t('Loading…')}</p>;
  const setCat = (categoryId: string) =>
    api(`/transactions/${id}`, { method: 'PATCH', body: { categoryId } }).then(reload);
  const SOURCE: Record<string, string> = {
    user: t('chosen by you'),
    user_rule: t('from your own rule'),
    external: t('from the bank'),
    system: t('recognised automatically'),
    none: t('not recognised'),
  };
  const facts: [string, any][] = [
    [t('Date'), dayLong(data.date)],
    [t('Account'), `${data.account} · ${data.accountRef}`],
    [t('Counterparty'), data.counterparty],
    [t('Counterparty account'), data.counterpartyAccount],
    [t('Description'), data.description],
    [t('Reference'), data.externalId],
    [t('Status'), data.status],
    [t('Came in through'), data.source],
    [t('Received'), new Date(data.receivedAt).toLocaleString(locale)],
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
            {t('‹ Back')}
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
            <p className="muted">{t('Transfer between your own accounts; not counted as spending or income.')}</p>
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
                  {data.amount < 0
                    ? t('Pay again')
                    : t('Send money to {name}', { name: data.counterparty ?? who(data) })}
                </a>
                <span className="muted small">
                  {data.amount < 0
                    ? t('Opens Pay with the same account, amount and description, to check before you send.')
                    : t('Opens Pay with their account number filled in.')}
                </span>
              </div>
            )}
        </section>
        <SplitCard t={data} reload={reload} />
        <PartsCard t={data} cats={cats.data} reload={reload} />
        <ReceiptCard key={id} id={id} has={data.hasReceipt} reload={reload} />
        {!data.internal && <MerchantCard tx={data} canEdit={me.data?.role === 'administrator'} onChange={reload} />}
        <section className="card">
          <h2>{t('Category')}</h2>
          <select value={data.categoryId} onChange={(e) => setCat(e.target.value)} aria-label={t('Category')}>
            {categoryChoices(cats.data, data.categoryId).map((c: any) => (
              <option key={c.id} value={c.id}>
                {c.icon} {c.label}
              </option>
            ))}
          </select>
          <p className="muted small">
            {t('Now: {category} ({source}). Changing it updates your insights straight away.', {
              category: data.category,
              source: SOURCE[data.categorySource] ?? data.categorySource,
            })}
          </p>
          <h2>{t('Tags')}</h2>
          <p className="muted small">
            {t('Your own labels, next to the category: a trip, a project, "work", "shared with Sam".')}
          </p>
          <TagEditor id={id} tags={data.tags} onChange={reload} />
          {data.seriesId && (
            <>
              <h2>{t('Recurring')}</h2>
              <p>
                {rich('Part of the pattern <a>{name}</a>.', {
                  a: (text) => (
                    <a href="#recurring">
                      <b>{text}</b>
                    </a>
                  ),
                  name: data.seriesName,
                })}
              </p>
            </>
          )}
          {data.similar.length > 0 && (
            <>
              <h2>{t('Earlier at {merchant}', { merchant: data.merchant })}</h2>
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
              <a href={`#transactions?merchant=${data.merchantId}`}>
                {t('All at {merchant} ›', { merchant: data.merchant })}
              </a>
            </>
          )}
        </section>
      </div>
    </>
  );
}
