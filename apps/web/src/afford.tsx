import { useState } from 'react';
import type { AffordAnswer } from '@patpfm/api-contract';
import { addDaysTo, api, dayLong, money, money0, todayIs } from './api';
import { rich, t } from './i18n';
import { euros } from './mortgage';
import { useData } from './usedata';

interface Account {
  id: string;
  type: string;
  status: string;
  inFreeToSpend: boolean;
}

const WORD = { yes: t('Yes, it fits'), tight: t('It fits, but only just'), no: t('No, not on that day') } as const;

/**
 * "Can I afford this?" on the Outlook: an amount and a day, checked against the predicted balance.
 * Nothing is kept unless the user asks to plan it, which adds it to the outlook as a one-off payment.
 */
export function AffordCheck({ onPlanned }: { onPlanned: () => void }) {
  const [amount, setAmount] = useState('');
  const [on, setOn] = useState(todayIs());
  const [name, setName] = useState('');
  const [answer, setAnswer] = useState<AffordAnswer | null>(null);
  const [error, setError] = useState('');
  const [planned, setPlanned] = useState(false);
  const accounts = useData<Account[]>('/accounts');
  const account = (accounts.data ?? []).find((a) => a.status === 'active' && a.inFreeToSpend && a.type === 'current');
  const cents = euros(amount || '0');
  const fail = (e: Error) => setError(e.message);
  const check = () => {
    setPlanned(false);
    api<AffordAnswer>('/afford', { method: 'POST', body: { amount: cents, on } })
      .then((a) => {
        setAnswer(a);
        setError('');
      })
      .catch((e) => {
        setAnswer(null);
        fail(e);
      });
  };
  const plan = () =>
    answer &&
    account &&
    api('/expected', {
      method: 'POST',
      body: {
        name: name.trim() || t('Planned payment'),
        amount: -answer.amount,
        date: answer.on,
        accountId: account.id,
      },
    })
      .then(() => {
        setPlanned(true);
        onPlanned();
      })
      .catch(fail);
  const a = answer;
  const b = (text: React.ReactNode) => <b>{text}</b>;
  return (
    <section className="card afford" data-afford>
      <h2>{t('Can I afford this?')}</h2>
      <p className="muted">
        {t(
          'Fill in what it costs and the day you would pay. The app puts it into your outlook and tells you whether your balance stays above your buffer afterwards.',
        )}
      </p>
      <form
        className="row form-row"
        onSubmit={(e) => {
          e.preventDefault();
          check();
        }}
      >
        <input
          aria-label={t('What is it?')}
          placeholder={t('What is it? e.g. Festival ticket')}
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          aria-label={t('What it costs')}
          placeholder={t('€ amount')}
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <input
          aria-label={t('The day you would pay')}
          type="date"
          min={todayIs()}
          max={addDaysTo(todayIs(), 85)}
          value={on}
          onChange={(e) => setOn(e.target.value)}
        />
        <button className="primary" disabled={!(cents > 0)}>
          {t('Check')}
        </button>
      </form>
      {error && <p className="conn-flag">{error}</p>}
      {a && (
        <div className={`afford-answer afford-${a.verdict}`} data-afford-verdict={a.verdict}>
          <b>{WORD[a.verdict]}</b>
          <p>
            {a.verdict === 'yes'
              ? a.buffer > 0
                ? rich(
                    'With {amount} on {day}, your lowest balance until {until} is <b>{lowest}</b> on {lowestDay}, which stays {above} above your buffer of {buffer}.',
                    {
                      b,
                      amount: money(a.amount),
                      day: dayLong(a.on),
                      until: dayLong(a.until),
                      lowest: money0(a.lowest.balance),
                      lowestDay: dayLong(a.lowest.date),
                      above: money0(a.lowest.balance - a.buffer),
                      buffer: money0(a.buffer),
                    },
                  )
                : rich('With {amount} on {day}, your lowest balance until {until} is <b>{lowest}</b> on {lowestDay}.', {
                    b,
                    amount: money(a.amount),
                    day: dayLong(a.on),
                    until: dayLong(a.until),
                    lowest: money0(a.lowest.balance),
                    lowestDay: dayLong(a.lowest.date),
                  })
              : a.verdict === 'tight'
                ? rich(
                    'With {amount} on {day}, your lowest balance until {until} is <b>{lowest}</b> on {lowestDay}: above zero, but {below} below your buffer of {buffer}.',
                    {
                      b,
                      amount: money(a.amount),
                      day: dayLong(a.on),
                      until: dayLong(a.until),
                      lowest: money0(a.lowest.balance),
                      lowestDay: dayLong(a.lowest.date),
                      below: money0(a.buffer - a.lowest.balance),
                      buffer: money0(a.buffer),
                    },
                  )
                : rich(
                    'With {amount} on {day}, your lowest balance until {until} is <b>{lowest}</b> on {lowestDay}: below zero.',
                    {
                      b,
                      amount: money(a.amount),
                      day: dayLong(a.on),
                      until: dayLong(a.until),
                      lowest: money0(a.lowest.balance),
                      lowestDay: dayLong(a.lowest.date),
                    },
                  )}{' '}
            {t('Without it the lowest would be {amount}.', { amount: money0(a.lowestWithout.balance) })}
          </p>
          {a.verdict !== 'yes' && (
            <p>
              {a.room > 0
                ? t('Up to {amount} would fit on that day with your buffer kept.', { amount: money0(a.room) })
                : t('Nothing extra fits on that day with your buffer kept. A later day, after your income, may fit.')}
            </p>
          )}
          {a.withinFreeToSpend === false && a.freeToSpend !== null && a.verdict !== 'no' && (
            <p data-afford-fts>
              {t(
                'It is more than your free to spend of {amount}: part of it comes out of what you keep apart for your goals and bills until your next income.',
                { amount: money0(a.freeToSpend) },
              )}
            </p>
          )}
          <p className="muted small">
            {t(
              'Counted with your expected payments and incomes and your usual day-to-day spending of {amount} a day. A prediction, not a promise.',
              { amount: money0(a.dayToDayPerDay) },
            )}
          </p>
          {planned ? (
            <p className="muted" data-afford-planned>
              {t('Planned: it now counts in your outlook and in free to spend. You can remove it under Recurring.')}
            </p>
          ) : (
            account &&
            a.verdict !== 'no' && (
              <button data-afford-plan onClick={plan}>
                {t('Plan it: keep it in my outlook')}
              </button>
            )
          )}
        </div>
      )}
    </section>
  );
}
