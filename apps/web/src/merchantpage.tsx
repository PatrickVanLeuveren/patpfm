import type { MerchantOverview } from '@patpfm/api-contract';
import { day, dayLong, money, money0, month, monthYear } from './api';
import { plural, t } from './i18n';
import { Bars } from './charts';
import { Logo, MapView } from './merchant';
import { CADENCE } from './pages';
import { Amt } from './tx';
import { useData } from './usedata';

/** One merchant: what you paid there this month and this year, per month, what recurs, and the latest payments. */
export function MerchantPage({ id }: { id: string }) {
  const { data, error } = useData<MerchantOverview>(`/merchants/${id}/overview`);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">{t('Loading…')}</p>;
  const { merchant: m } = data;
  const place = [m.address, m.city].filter(Boolean).join(', ');
  const paid = data.months.filter((x) => x.count > 0).length;
  const times = data.months.reduce((sum, x) => sum + x.count, 0);
  return (
    <div className="merchant-page" data-merchant-page={m.id}>
      <p>
        <a
          href="#insights"
          onClick={(e) => {
            if (history.length > 1) {
              e.preventDefault();
              history.back();
            }
          }}
        >
          {t('‹ Back')}
        </a>
      </p>
      <section className="card">
        <div className="row">
          <Logo src={m.logoUrl} icon={m.icon ?? '🏪'} big />
          <div>
            <h1>{m.name}</h1>
            <p className="muted">
              {[m.category, place && `📍 ${place}`].filter(Boolean).join(' · ')}
              {m.website && (
                <>
                  {(m.category || place) && ' · '}
                  <a href={m.website} target="_blank" rel="noreferrer">
                    {m.website.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')} ↗
                  </a>
                </>
              )}
            </p>
          </div>
        </div>
        {data.count === 0 ? (
          <p className="muted">{t('You have not paid here yet.')}</p>
        ) : (
          <>
            <div className="stats three">
              <div className="stat">
                <span>{t('This month')}</span>
                <b>{money(data.thisMonth)}</b>
              </div>
              <div className="stat">
                <span>{t('{year} so far', { year: data.year })}</span>
                <b>{money0(data.thisYear)}</b>
                {data.lastYear > 0 && (
                  <small className="muted">
                    {t('{amount} in all of {year}', { amount: money0(data.lastYear), year: data.year - 1 })}
                  </small>
                )}
              </div>
              {data.average != null && (
                <div className="stat">
                  <span>{t('A payment here')}</span>
                  <b>{money(data.average)}</b>
                  <small className="muted">
                    {paid >= 10 && times >= 12
                      ? t('on average · {n}× in the last 12 months, about {perMonth}× a month', {
                          n: times,
                          perMonth: Math.round(times / 12),
                        })
                      : t('on average · {n}× in the last 12 months', { n: times })}
                  </small>
                </div>
              )}
            </div>
            <p className="muted small">
              {[
                data.first && data.first !== data.last
                  ? plural(data.count, '{n} payment since {date}', '{n} payments since {date}', {
                      date: `${day(data.first)} ${data.first.slice(0, 4)}`,
                    })
                  : plural(data.count, '{n} payment', '{n} payments'),
                data.last && t('the latest on {date}', { date: `${day(data.last)} ${data.last.slice(0, 4)}` }),
                data.received > 0 && t('{amount} came back in the last 12 months', { amount: money(data.received) }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </>
        )}
      </section>
      {data.count > 0 && (
        <div className="grid2">
          <section className="card">
            <h2>{t('Per month')}</h2>
            <Bars
              data={data.months.map((x) => ({
                label: month(`${x.month}-01`),
                value: x.amount,
                title: `${monthYear(`${x.month}-01`)} · ${x.count}×`,
              }))}
              format={money0}
              height={170}
              partialLast
            />
            {data.recurring.length > 0 && (
              <>
                <h2>{t('Recurring here')}</h2>
                <ul className="trips">
                  {data.recurring.map((r) => (
                    <li key={r.id}>
                      <a className="plain trip-line" href={`#recurring/${r.id}`}>
                        <span>
                          {r.name}{' '}
                          <span className="muted small">
                            ·{' '}
                            {[CADENCE[r.cadence] ?? r.cadence, r.next && t('next around {date}', { date: day(r.next) })]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </span>
                        <b>{money(r.amount)}</b>
                      </a>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
          <section className="card">
            <h2>{t('Latest payments')}</h2>
            <ul className="trips">
              {data.payments.map((p) => (
                <li key={p.id}>
                  <a className="plain trip-line" href={`#transactions/${p.id}`}>
                    <span>
                      {dayLong(p.day)} {p.day.slice(0, 4)}
                      {p.description && <span className="muted small"> · {p.description}</span>}
                    </span>
                    <b className="trip-total">
                      <Amt v={p.amount} />
                    </b>
                  </a>
                </li>
              ))}
            </ul>
            <a className="button" href={`#transactions?merchant=${m.id}`}>
              {t('All payments at {merchant} ›', { merchant: m.name })}
            </a>
          </section>
        </div>
      )}
      {m.latitude != null && m.longitude != null && (
        <section className="card">
          <MapView lat={m.latitude} lon={m.longitude} title={m.name} />
        </section>
      )}
    </div>
  );
}
