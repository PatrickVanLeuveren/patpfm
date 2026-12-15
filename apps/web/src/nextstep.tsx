import { useState } from 'react';
import type { IncomeRhythm, StepAhead } from '@patpfm/api-contract';
import { api, money0, monthYear } from './api';
import { useData } from './usedata';

/**
 * One step when the balance is sliding, under the trend on the Outlook: a budget on the category
 * that grew most, set with one tap, or a look at the subscriptions. Nothing when the balance holds.
 */
export function NextStepCard({ onDone }: { onDone: () => void }) {
  const { data, reload } = useData<StepAhead>('/outlook/step');
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  if (!data?.falling || data.perMonth === null) return null;
  const s = data.step;
  const set = () =>
    s?.kind === 'budget' &&
    api(`/budgets/${s.categoryId}`, { method: 'PUT', body: { amount: s.amount } })
      .then(() => {
        setDone(`Budget set: ${money0(s.amount)} a month for ${s.name}. You follow it under Insights.`);
        reload();
        onDone();
      })
      .catch((e: Error) => setError(e.message));
  return (
    <section className="card next-step" data-next-step={s?.kind ?? 'none'}>
      <h2>One step to turn it around</h2>
      <p>
        The level of your balance went down by about <b>{money0(-data.perMonth)} a month</b>.
      </p>
      {done ? (
        <p data-next-step-done>{done}</p>
      ) : s?.kind === 'budget' ? (
        <>
          <p>
            {s.icon} In the last 30 days {money0(s.now)} went to <b>{s.name}</b>, {money0(s.saves)} more than the{' '}
            {money0(s.usual)} you usually spend there. Back at your usual, that is {money0(s.saves)} a month that stays
            with you.
          </p>
          <div className="row">
            <button className="primary" onClick={set}>
              Set a budget of {money0(s.amount)} a month
            </button>
            <a href="#insights">See where it goes</a>
          </div>
        </>
      ) : s?.kind === 'subscriptions' ? (
        <>
          <p>
            No category of everyday spending grew much. Your {s.count} subscription{s.count === 1 ? '' : 's'} cost{' '}
            {s.count === 1 ? 's' : ''} {money0(s.perMonth)} a month together: one you no longer use is the quickest
            saving.
          </p>
          <a className="button" href="#recurring">
            Look through your subscriptions
          </a>
        </>
      ) : (
        <p className="muted">
          Nothing stands out in your everyday spending or subscriptions. Look at the expected payments below for one
          that changed.
        </p>
      )}
      {error && <p className="conn-flag">{error}</p>}
    </section>
  );
}

/**
 * For income that is not the same every month, on Home: what came in per month, a careful month,
 * and whether that covers what a month costs. The buffer it proposes is set with one tap.
 */
export function IncomeRhythmCard({ onSaved }: { onSaved: () => void }) {
  const { data, reload } = useData<IncomeRhythm>('/income/rhythm');
  const [error, setError] = useState('');
  if (!data?.varies || data.careful === null || data.lowest === null || data.highest === null) return null;
  const max = Math.max(data.highest, data.monthlyCosts, 1);
  const leaves = data.carefulLeaves ?? 0;
  const setBuffer = () =>
    data.suggestedBuffer !== null &&
    api('/preferences', { method: 'PATCH', body: { safetyBuffer: data.suggestedBuffer } })
      .then(() => {
        reload();
        onSaved();
      })
      .catch((e: Error) => setError(e.message));
  return (
    <section className="card income-rhythm" data-income-rhythm>
      <h2>Your income varies</h2>
      <p>
        Over the last {data.months.length} months between <b>{money0(data.lowest)}</b> and <b>{money0(data.highest)}</b>{' '}
        came in per month. A careful month is <b>{money0(data.careful)}</b>: the lowest of them.
      </p>
      <div
        className="income-bars"
        role="img"
        aria-label={`Income per month: ${data.months.map((m) => `${monthYear(m.month)} ${money0(m.income)}`).join(', ')}. A month costs about ${money0(data.monthlyCosts)}.`}
      >
        {data.months.map((m) => (
          <i
            key={m.month}
            className={m.income < data.monthlyCosts ? 'low' : ''}
            style={{ height: `${(m.income / max) * 100}%` }}
            title={`${monthYear(m.month)}: ${money0(m.income)}`}
          />
        ))}
        <u style={{ bottom: `${(data.monthlyCosts / max) * 100}%` }} />
      </div>
      <div className="income-months muted small" aria-hidden>
        {data.months.map((m) => (
          <span key={m.month}>{monthYear(m.month).slice(0, 3)}</span>
        ))}
      </div>
      <p>
        Your fixed costs and usual day-to-day spending come to about {money0(data.monthlyCosts)} a month (the line).{' '}
        {leaves >= 0
          ? `A careful month covers that, with ${money0(leaves)} left.`
          : `A careful month is ${money0(-leaves)} short of that, so a low month leans on a good one.`}
      </p>
      {data.suggestedBuffer !== null && (
        <div className="row">
          <button className="primary" data-income-buffer onClick={setBuffer}>
            Keep {money0(data.suggestedBuffer)} as a buffer
          </button>
          <span className="muted small">
            {data.buffer > 0 ? `Your buffer is ${money0(data.buffer)} now. ` : ''}Free to spend then leaves that amount
            alone.
          </span>
        </div>
      )}
      <p className="muted small">
        Free to spend counts only income the app expects from a pattern. Money that may or may not come is added the day
        it arrives, never before.
      </p>
      {error && <p className="conn-flag">{error}</p>}
    </section>
  );
}
