import { useState } from 'react';
import type { BudgetProposal } from '@patpfm/api-contract';
import { api, day, money0 } from './api';
import { plural, rich, t } from './i18n';
import { useData } from './usedata';
import { Empty } from './art';

const euros = (v: string) => Math.round(Number(v.replace(',', '.')) * 100);
const STATUS: Record<string, [string, string]> = {
  on_track: [t('on track'), 'good'],
  fast: [t('going fast'), 'warn'],
  over: [t('used up'), 'bad'],
};

/**
 * One budget as a track: what is spent, and a mark where an even pace would be today.
 * The state is also written out, so it never depends on colour alone.
 */
export function BudgetBar({ b }: { b: any }) {
  const max = Math.max(b.amount, b.spent, 1);
  const pct = (v: number) => `${Math.min(100, Math.max(0, (v / max) * 100))}%`;
  return (
    <div
      className="budget-track"
      role="img"
      aria-label={t('{name}: {spent} of {budget} spent; an even pace would be at {expected} today', {
        name: b.name,
        spent: money0(b.spent),
        budget: money0(b.amount),
        expected: money0(b.expected),
      })}
    >
      <i className={b.status} style={{ width: pct(b.spent) }} />
      {b.spent > b.amount && (
        <u style={{ left: pct(b.amount) }} title={t('Budget {amount}', { amount: money0(b.amount) })} />
      )}
      <s
        style={{ left: pct(b.expected) }}
        title={t('An even pace would be at {amount} today', { amount: money0(b.expected) })}
      />
    </div>
  );
}

/** Budgets per category for the financial month, with what is left per week. */
export function Budgets() {
  const { data, reload } = useData<any>('/budgets');
  const [form, setForm] = useState<{ category: string; amount: string } | null>(null);
  const proposal = useData<BudgetProposal>('/budgets/proposal');
  const [error, setError] = useState('');
  if (!data) return null;
  const proposed = proposal.data?.budgets ?? [];
  const run = (p: Promise<unknown>) =>
    p
      .then(() => {
        setError('');
        setForm(null);
        reload();
        proposal.reload();
      })
      .catch((e) => setError(e.message));
  const save = (category: string, amount: number) =>
    run(api(`/budgets/${category}`, { method: 'PUT', body: { amount } }));
  const usual = form && data.options.find((o: any) => o.id === form.category)?.usual;
  const start = () =>
    setForm({
      category: data.options[0]?.id ?? '',
      amount: data.options[0] ? String(Math.round(data.options[0].usual / 100)) : '',
    });
  return (
    <section className="card budgets" data-budgets>
      <div className="row between">
        <h2>{t('Budgets')}</h2>
        {!form && data.options.length > 0 && <button onClick={start}>{t('+ Add budget')}</button>}
      </div>
      <p className="muted small">
        {plural(
          data.period.daysLeft,
          'An amount per category for your financial month ({start} to {end}, {n} day left). "Per week" is what is left, spread over those days.',
          'An amount per category for your financial month ({start} to {end}, {n} days left). "Per week" is what is left, spread over those days.',
          { start: day(data.period.start), end: day(data.period.end) },
        )}
      </p>
      {form && (
        <div className="row form-row">
          <select
            aria-label={t('Category')}
            value={form.category}
            onChange={(e) => {
              const o = data.options.find((x: any) => x.id === e.target.value);
              setForm({ category: e.target.value, amount: o ? String(Math.round(o.usual / 100)) : form.amount });
            }}
          >
            {data.options.map((o: any) => (
              <option key={o.id} value={o.id}>
                {o.icon} {o.name}
              </option>
            ))}
          </select>
          <span className="unit-input">
            <span>€</span>
            <input
              aria-label={t('Budget per month')}
              inputMode="decimal"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
            />
          </span>
          <button
            className="primary"
            disabled={!form.category || !(euros(form.amount) > 0)}
            onClick={() => save(form.category, euros(form.amount))}
          >
            {t('Set budget')}
          </button>
          <button onClick={() => setForm(null)}>{t('Cancel')}</button>
          {usual ? (
            <span className="muted small">
              {t('You usually spend about {amount} a month here.', { amount: money0(usual) })}
            </span>
          ) : null}
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!data.budgets.length && !form && proposed.length > 0 && (
        <div className="budget-proposal" data-budget-proposal>
          <b>{t('Start from what you usually spend')}</b>
          <p className="muted small">
            {t(
              'The categories of everyday spending where most goes out, each at your usual amount per month. You can change or remove every one of them afterwards.',
            )}
          </p>
          <ul>
            {proposed.map((b) => (
              <li key={b.categoryId}>
                <span>
                  {b.icon} {b.name}
                </span>
                <b>{money0(b.amount)}</b>
              </li>
            ))}
          </ul>
          <button
            className="primary"
            onClick={() => run(api('/budgets/proposal', { method: 'POST' }))}
            data-budget-proposal-set
          >
            {plural(proposed.length, 'Set this budget', 'Set these {n} budgets')}
          </button>
        </div>
      )}
      {!data.budgets.length && !form && !proposed.length && (
        <Empty art="spending-insights">
          {t('No budgets yet. A budget for one or two categories you want to keep an eye on is enough to start.')}
        </Empty>
      )}
      {data.budgets.map((b: any) => (
        <div className="budget" key={b.id}>
          <div className="row between">
            <b>
              {b.icon} {b.name}
            </b>
            <span className={`status ${STATUS[b.status][1]}`}>{STATUS[b.status][0]}</span>
          </div>
          <BudgetBar b={b} />
          <div className="row between small">
            <span>
              {rich('{spent} of {budget}', {
                spent: money0(b.spent),
                budget: (
                  <span className="unit-input bare">
                    <span>€</span>
                    <input
                      className="bare"
                      aria-label={t('Budget for {name}', { name: b.name })}
                      inputMode="decimal"
                      key={b.amount}
                      defaultValue={Math.round(b.amount / 100)}
                      onBlur={(e) => {
                        const v = euros(e.target.value);
                        if (v > 0 && v !== b.amount) save(b.categoryId, v);
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                    />
                  </span>
                ),
              })}
            </span>
            <span>
              {b.left >= 0
                ? rich('<b>{left}</b> left · <b>{weekly}</b> per week', {
                    b: (text) => <b>{text}</b>,
                    left: money0(b.left),
                    weekly: money0(b.weekly),
                  })
                : rich('<b>{amount}</b> over', { b: (text) => <b>{text}</b>, amount: money0(-b.left) })}
            </span>
            <button className="link" onClick={() => run(api(`/budgets/${b.categoryId}`, { method: 'DELETE' }))}>
              {t('Remove')}
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
