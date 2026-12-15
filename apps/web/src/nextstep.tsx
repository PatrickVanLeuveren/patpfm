import { useState } from 'react';
import type { IncomeRhythm, StepAhead } from '@patpfm/api-contract';
import { api, money0, monthYear } from './api';
import { plural, rich, t } from './i18n';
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
        setDone(
          t('Budget set: {amount} a month for {name}. You follow it under Insights.', {
            amount: money0(s.amount),
            name: s.name,
          }),
        );
        reload();
        onDone();
      })
      .catch((e: Error) => setError(e.message));
  return (
    <section className="card next-step" data-next-step={s?.kind ?? 'none'}>
      <h2>{t('One step to turn it around')}</h2>
      <p>
        {rich('The level of your balance went down by about <b>{amount} a month</b>.', {
          b: (text) => <b>{text}</b>,
          amount: money0(-data.perMonth),
        })}
      </p>
      {done ? (
        <p data-next-step-done>{done}</p>
      ) : s?.kind === 'budget' ? (
        <>
          <p>
            {rich(
              '{icon} In the last 30 days {now} went to <b>{name}</b>, {saves} more than the {usual} you usually spend there. Back at your usual, that is {saves} a month that stays with you.',
              {
                b: (text) => <b>{text}</b>,
                icon: s.icon,
                now: money0(s.now),
                name: s.name,
                saves: money0(s.saves),
                usual: money0(s.usual),
              },
            )}
          </p>
          <div className="row">
            <button className="primary" onClick={set}>
              {t('Set a budget of {amount} a month', { amount: money0(s.amount) })}
            </button>
            <a href="#insights">{t('See where it goes')}</a>
          </div>
        </>
      ) : s?.kind === 'subscriptions' ? (
        <>
          <p>
            {plural(
              s.count,
              'No category of everyday spending grew much. Your {n} subscription costs {amount} a month: one you no longer use is the quickest saving.',
              'No category of everyday spending grew much. Your {n} subscriptions cost {amount} a month together: one you no longer use is the quickest saving.',
              { amount: money0(s.perMonth) },
            )}
          </p>
          <a className="button" href="#recurring">
            {t('Look through your subscriptions')}
          </a>
        </>
      ) : (
        <p className="muted">
          {t(
            'Nothing stands out in your everyday spending or subscriptions. Look at the expected payments below for one that changed.',
          )}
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
      <h2>{t('Your income varies')}</h2>
      <p>
        {rich(
          'Over the last {n} months between <b>{lowest}</b> and <b>{highest}</b> came in per month. A careful month is <b>{careful}</b>: the lowest of them.',
          {
            b: (text) => <b>{text}</b>,
            n: data.months.length,
            lowest: money0(data.lowest),
            highest: money0(data.highest),
            careful: money0(data.careful),
          },
        )}
      </p>
      <div
        className="income-bars"
        role="img"
        aria-label={t('Income per month: {months}. A month costs about {costs}.', {
          months: data.months.map((m) => `${monthYear(m.month)} ${money0(m.income)}`).join(', '),
          costs: money0(data.monthlyCosts),
        })}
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
        {t('Your fixed costs and usual day-to-day spending come to about {costs} a month (the line).', {
          costs: money0(data.monthlyCosts),
        })}{' '}
        {leaves >= 0
          ? t('A careful month covers that, with {amount} left.', { amount: money0(leaves) })
          : t('A careful month is {amount} short of that, so a low month leans on a good one.', {
              amount: money0(-leaves),
            })}
      </p>
      {data.suggestedBuffer !== null && (
        <div className="row">
          <button className="primary" data-income-buffer onClick={setBuffer}>
            {t('Keep {amount} as a buffer', { amount: money0(data.suggestedBuffer) })}
          </button>
          <span className="muted small">
            {data.buffer > 0 ? `${t('Your buffer is {amount} now.', { amount: money0(data.buffer) })} ` : ''}
            {t('Free to spend then leaves that amount alone.')}
          </span>
        </div>
      )}
      <p className="muted small">
        {t(
          'Free to spend counts only income the app expects from a pattern. Money that may or may not come is added the day it arrives, never before.',
        )}
      </p>
      {error && <p className="conn-flag">{error}</p>}
    </section>
  );
}
