import type { InvestRoom as Room } from '@patpfm/api-contract';
import { money0 } from './api';
import { plural, t } from './i18n';
import { useData } from './usedata';

const REASON: Record<Room['reasons'][number], (r: Room) => string> = {
  history: (r) =>
    plural(
      r.months,
      'There is one month of bank data so far; the sums need three to know your usual spending.',
      'There are {n} months of bank data so far; the sums need three to know your usual spending.',
    ),
  debt: (r) =>
    t('First pay off {debts}: a loan like that usually costs more than investing brings in.', {
      debts:
        r.debts.length > 1
          ? t('{list} and {last}', { list: r.debts.slice(0, -1).join(', '), last: r.debts.at(-1) ?? '' })
          : (r.debts[0] ?? ''),
    }),
  room: (r) =>
    r.room > 0
      ? t('After the buffer and your goals there is less than {amount} left. Keep building your savings first.', {
          amount: money0(100000),
        })
      : t('Your savings do not cover the buffer and your goals yet. Keep building them first.'),
  kept: () => t('Lately more went out than came in. Investing works with money you can keep, month after month.'),
};

/**
 * Room to invest: savings minus what is put aside for goals minus a buffer of three months of
 * spending. Shown where an investment plan would be, before there is one. The app does the sums only.
 */
export function InvestRoom() {
  const { data: r } = useData<Room>('/investments/room');
  if (!r) return null;
  return (
    <section className="card invest-room" data-invest-room={r.ready ? 'ready' : 'not-yet'}>
      <h2>{t('Room to invest')}</h2>
      <table className="room-sum">
        <tbody>
          <tr>
            <td>{t('Your savings')}</td>
            <td className="num">{money0(r.savings)}</td>
          </tr>
          <tr>
            <td>{t('Put aside for your goals')}</td>
            <td className="num">− {money0(r.goals)}</td>
          </tr>
          <tr>
            <td>
              {t('A buffer for setbacks')}
              <div className="muted small">
                {t('{n} months of spending, {amount} a month', {
                  n: r.bufferMonths,
                  amount: money0(r.monthlySpending),
                })}
              </div>
            </td>
            <td className="num">− {money0(r.buffer)}</td>
          </tr>
          <tr className="total">
            <td>{r.room >= 0 ? t('Left you may not need for years') : t('Short of a full buffer')}</td>
            <td className="num" data-room>
              {money0(Math.abs(r.room))}
            </td>
          </tr>
        </tbody>
      </table>
      {r.ready ? (
        <p data-room-ready>
          {t(
            '✅ There is room to start investing. Money you will not need for five years or more can grow in a broad index fund; money you need sooner is better off in savings.',
          )}
        </p>
      ) : r.reasons.length ? (
        <>
          <p>{t('Not yet, because:')}</p>
          <ul className="room-reasons" data-room-reasons>
            {r.reasons.map((k) => (
              <li key={k} data-reason={k}>
                {REASON[k](r)}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <details className="room-steps">
        <summary>{t('How do you start?')}</summary>
        <ol>
          <li>{t('Choose a bank or broker with low costs for an investment account.')}</li>
          <li>{t('Pick a broad index fund, for example one that follows the whole world.')}</li>
          <li>{t('Set a monthly amount you can keep up, and leave the buffer in savings.')}</li>
          <li>{t('When the first deposit shows in your bank data, add it here as your investment plan.')}</li>
        </ol>
      </details>
      <p className="muted small">
        {t(
          'These are sums, not advice: the app does not know your plans and does not choose for you. The value of an investment can go down as well as up.',
        )}
      </p>
    </section>
  );
}
