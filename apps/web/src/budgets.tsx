import { useState } from 'react';
import type { BudgetProposal } from '@patpfm/api-contract';
import { api, day, money0 } from './api';
import { useData } from './usedata';
import { Empty } from './art';

const euros = (v: string) => Math.round(Number(v.replace(',', '.')) * 100);
const STATUS: Record<string, [string, string]> = {
  on_track: ['on track', 'good'],
  fast: ['going fast', 'warn'],
  over: ['used up', 'bad'],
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
      aria-label={`${b.name}: ${money0(b.spent)} of ${money0(b.amount)} spent; an even pace would be at ${money0(b.expected)} today`}
    >
      <i className={b.status} style={{ width: pct(b.spent) }} />
      {b.spent > b.amount && <u style={{ left: pct(b.amount) }} title={`Budget ${money0(b.amount)}`} />}
      <s style={{ left: pct(b.expected) }} title={`An even pace would be at ${money0(b.expected)} today`} />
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
        <h2>Budgets</h2>
        {!form && data.options.length > 0 && <button onClick={start}>+ Add budget</button>}
      </div>
      <p className="muted small">
        An amount per category for your financial month ({day(data.period.start)} to {day(data.period.end)},{' '}
        {data.period.daysLeft} {data.period.daysLeft === 1 ? 'day' : 'days'} left). "Per week" is what is left, spread
        over those days.
      </p>
      {form && (
        <div className="row form-row">
          <select
            aria-label="Category"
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
              aria-label="Budget per month"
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
            Set budget
          </button>
          <button onClick={() => setForm(null)}>Cancel</button>
          {usual ? <span className="muted small">You usually spend about {money0(usual)} a month here.</span> : null}
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!data.budgets.length && !form && proposed.length > 0 && (
        <div className="budget-proposal" data-budget-proposal>
          <b>Start from what you usually spend</b>
          <p className="muted small">
            The categories of everyday spending where most goes out, each at your usual amount per month. You can change
            or remove every one of them afterwards.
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
            Set these {proposed.length === 1 ? 'budget' : `${proposed.length} budgets`}
          </button>
        </div>
      )}
      {!data.budgets.length && !form && !proposed.length && (
        <Empty art="spending-insights">
          No budgets yet. A budget for one or two categories you want to keep an eye on is enough to start.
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
              {money0(b.spent)} of{' '}
              <span className="unit-input bare">
                <span>€</span>
                <input
                  className="bare"
                  aria-label={`Budget for ${b.name}`}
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
            </span>
            <span>
              {b.left >= 0 ? (
                <>
                  <b>{money0(b.left)}</b> left · <b>{money0(b.weekly)}</b> per week
                </>
              ) : (
                <>
                  <b>{money0(-b.left)}</b> over
                </>
              )}
            </span>
            <button className="link" onClick={() => run(api(`/budgets/${b.categoryId}`, { method: 'DELETE' }))}>
              Remove
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
