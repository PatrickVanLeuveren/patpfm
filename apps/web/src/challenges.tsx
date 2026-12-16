import type { Challenge, ChallengeOffer, ChallengesAnswer } from '@patpfm/api-contract';
import { api, day } from './api';
import { t } from './i18n';
import { useAction, useData } from './usedata';

const ICON: Record<Challenge['kind'], string> = {
  no_spend_weekend: '🛋️',
  week_under_usual: '📉',
  save_more_each_week: '🪙',
};
const ENDED: Record<Challenge['status'], string> = {
  active: '',
  won: t('made it'),
  lost: t('not this time'),
  stopped: t('stopped'),
};
const days = (c: { startsOn: string; endsOn: string }) => `${day(c.startsOn)} – ${day(c.endsOn)}`;

/**
 * Challenges on Goals: something short to try, a weekend without spending, a week under your
 * usual, a euro more to savings each week. The app keeps count from the payments by itself.
 */
export function ChallengesCard() {
  const { data, reload } = useData<ChallengesAnswer>('/challenges');
  const { error, run } = useAction(reload);
  if (!data) return null;
  const start = (o: ChallengeOffer) => run(api('/challenges', { method: 'POST', body: { kind: o.kind } }));
  const stop = (c: Challenge) =>
    confirm(t('Stop the challenge "{title}"? It does not count for your streak.', { title: c.title })) &&
    run(api(`/challenges/${c.id}`, { method: 'DELETE' }));
  return (
    <section className="card challenges" id="goals-challenges" data-challenges>
      <div className="challenge-head">
        <h2>{t('Challenges')}</h2>
        {data.won > 0 && (
          <span className="tag" data-streak={data.streak}>
            {data.streak > 1 ? t('🔥 {n} in a row', { n: data.streak }) : t('🏅 {n} made', { n: data.won })}
          </span>
        )}
      </div>
      <p className="muted small">
        {t(
          'Something short to try with your money. You only start it: the app keeps count from your payments, and tells you how it went.',
        )}
      </p>
      {data.active.map((c) => (
        <div className="challenge running" key={c.id} data-challenge={c.kind}>
          <div className="challenge-line">
            <span>
              <b>
                {ICON[c.kind]} {c.title}
              </b>
              <br />
              <span className="muted small">{days(c)}</span>
            </span>
            {c.status === 'active' ? (
              <button className="link" onClick={() => stop(c)}>
                {t('Stop')}
              </button>
            ) : (
              <span className={`tag ${c.status}`}>{ENDED[c.status]}</span>
            )}
          </div>
          <span className="meter" role="img" aria-label={t('{pct}% of its days have passed', { pct: c.donePct })}>
            <i style={{ width: `${c.donePct}%` }} />
          </span>
          <p className="small">{c.progress}</p>
        </div>
      ))}
      {data.offers.map((o) => (
        <div className="challenge" key={o.kind} data-offer={o.kind}>
          <div className="challenge-line">
            <span>
              <b>
                {ICON[o.kind]} {o.title}
              </b>
              <br />
              <span className="muted small">{o.what}</span>
            </span>
            <button className="primary" onClick={() => start(o)}>
              {t('Start')}
            </button>
          </div>
        </div>
      ))}
      {error && <p className="error">{error}</p>}
      {data.past.length > 0 && (
        <details className="challenge-past">
          <summary className="muted small">{t('Earlier challenges ({n})', { n: data.past.length })}</summary>
          <ul>
            {data.past.map((c) => (
              <li key={c.id} data-past={c.status}>
                <span>
                  {ICON[c.kind]} {c.title} <span className="muted small">· {days(c)}</span>
                  <br />
                  <span className="muted small">{c.progress}</span>
                </span>
                <span className={`tag ${c.status}`}>{ENDED[c.status]}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
