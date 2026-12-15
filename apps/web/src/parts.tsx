import { useState } from 'react';
import type { PartsAnswer } from '@patpfm/api-contract';
import { api, categoryChoices, money } from './api';
import { locale, t } from './i18n';
import { useAction } from './usedata';

interface Category {
  id: string;
  parentId?: string | null;
  kind: string;
  icon: string;
  label: string;
}
interface Payment {
  id: string;
  amount: number;
  internal: boolean;
  sharedOut: number;
  categoryId: string;
  category: string;
  parts: PartsAnswer['parts'];
}
interface Line {
  categoryId: string;
  amount: string;
}

/** What someone typed as euros, in cents; NaN when it is no amount. */
const cents = (s: string) => {
  const v = s.replace(/[\s€]/g, '').replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : NaN;
};
const euros = (c: number) => (c / 100).toFixed(2);

/**
 * A payment divided over categories, on the page of a transaction: one receipt that is partly
 * groceries and partly household, or cash from a machine and what it went to. What gets no part
 * stays in the category of the payment itself.
 */
export function PartsCard({ t: tx, cats, reload }: { t: Payment; cats: Category[] | undefined; reload: () => void }) {
  const [lines, setLines] = useState<Line[] | null>(null);
  const { error, run } = useAction(reload);
  if (tx.amount >= 0 || tx.internal) return null;
  const own = -tx.amount - tx.sharedOut;
  const choices = categoryChoices(cats).filter((c) => c.kind === 'expense' && c.id !== tx.categoryId);
  const start = () =>
    setLines(
      tx.parts.length
        ? tx.parts.map((p) => ({ categoryId: p.categoryId, amount: euros(p.amount) }))
        : [{ categoryId: '', amount: '' }],
    );
  if (!lines) {
    const rest = own - tx.parts.reduce((a, p) => a + p.amount, 0);
    return (
      <section className="card parts-card" data-parts={tx.parts.length}>
        <h2>{t('Divide over categories')}</h2>
        {tx.parts.length ? (
          <>
            <table className="tx">
              <tbody>
                {tx.parts.map((p) => (
                  <tr key={p.categoryId} data-part>
                    <td>
                      {p.icon} {p.category}
                    </td>
                    <td className="right">{money(p.amount)}</td>
                  </tr>
                ))}
                <tr className="muted" data-part-rest>
                  <td>{t('Stays in {category}', { category: tx.category })}</td>
                  <td className="right">{money(rest)}</td>
                </tr>
              </tbody>
            </table>
            <div className="row">
              <button onClick={start}>{t('Change')}</button>
              <button className="link" onClick={() => run(api(`/transactions/${tx.id}/parts`, { method: 'DELETE' }))}>
                {t('Make it one payment again')}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="muted small">
              {t(
                'One payment for several things, or cash you spent on different things? Give a part of it a category of its own. Your insights and budgets count each part where it belongs.',
              )}
            </p>
            <button onClick={start}>{t('Divide this payment')}</button>
          </>
        )}
        {error && <p className="error">{error}</p>}
      </section>
    );
  }
  const amounts = lines.map((l) => cents(l.amount));
  const total = amounts.reduce((a, v) => a + (Number.isNaN(v) ? 0 : v), 0);
  const ready = lines.every((l, i) => l.categoryId && amounts[i] > 0) && total <= own;
  const change = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const save = () =>
    run(
      api(`/transactions/${tx.id}/parts`, {
        method: 'PUT',
        body: { parts: lines.map((l, i) => ({ categoryId: l.categoryId, amount: amounts[i] })) },
      }),
    ).then((ok) => ok && setLines(null));
  return (
    <section className="card parts-card" data-parts="editing">
      <h2>{t('Divide over categories')}</h2>
      {lines.map((l, i) => (
        <div className="row part-line" key={i}>
          <select
            value={l.categoryId}
            onChange={(e) => change(i, { categoryId: e.target.value })}
            aria-label={t('Category of part {n}', { n: i + 1 })}
          >
            <option value="">{t('Choose a category')}</option>
            {choices
              .filter((c) => c.id === l.categoryId || !lines.some((x) => x.categoryId === c.id))
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.icon} {c.label}
                </option>
              ))}
          </select>
          <input
            inputMode="decimal"
            placeholder={(0).toLocaleString(locale, { minimumFractionDigits: 2 })}
            value={l.amount}
            onChange={(e) => change(i, { amount: e.target.value })}
            aria-label={t('Amount of part {n}', { n: i + 1 })}
          />
          {lines.length > 1 && (
            <button
              className="link"
              onClick={() => setLines(lines.filter((_, j) => j !== i))}
              aria-label={t('Remove part')}
            >
              ✕
            </button>
          )}
        </div>
      ))}
      <p className={total > own ? 'error' : 'muted small'} data-part-left>
        {total > own
          ? t('That is {amount} more than the payment.', { amount: money(total - own) })
          : t('{amount} stays in {category}.', { amount: money(own - total), category: tx.category })}
      </p>
      <div className="row">
        <button className="primary" disabled={!ready} onClick={save}>
          {t('Save')}
        </button>
        {lines.length < 10 && (
          <button onClick={() => setLines([...lines, { categoryId: '', amount: '' }])}>{t('Add a part')}</button>
        )}
        <button className="link" onClick={() => setLines(null)}>
          {t('Cancel')}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </section>
  );
}
