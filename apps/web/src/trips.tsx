import { useState } from 'react';
import type { Trip, TripSummary } from '@patpfm/api-contract';
import { api, day, dayLong, money, money0, todayIs } from './api';
import { locale, plural, t } from './i18n';
import { Bars, Ranked } from './charts';
import { useAction, useData } from './usedata';

const STATE: Record<Trip['state'], string> = { upcoming: t('coming up'), now: t('now'), over: '' };
const when = (trip: { startsOn: string; endsOn: string }) =>
  trip.startsOn === trip.endsOn
    ? `${day(trip.startsOn)} ${trip.endsOn.slice(0, 4)}`
    : `${day(trip.startsOn)} – ${day(trip.endsOn)} ${trip.endsOn.slice(0, 4)}`;

/** The name and the days of a trip: to add one, or to change the one there is. */
function TripForm({ trip, done, cancel }: { trip?: Trip; done: (trip: Trip) => void; cancel: () => void }) {
  const [name, setName] = useState(trip?.name ?? '');
  const [startsOn, setStartsOn] = useState(trip?.startsOn ?? todayIs());
  const [endsOn, setEndsOn] = useState(trip?.endsOn ?? '');
  const [error, setError] = useState('');
  const save = () =>
    api<Trip>(trip ? `/trips/${trip.id}` : '/trips', {
      method: trip ? 'PUT' : 'POST',
      body: { name, startsOn, endsOn },
    })
      .then(done)
      .catch((e: Error) => setError(e.message));
  return (
    <form
      className="trip-form"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label>
        {t('Name')}
        <input
          value={name}
          maxLength={30}
          placeholder={t('Lisbon')}
          autoFocus
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        {t('First day')}
        <input
          type="date"
          value={startsOn}
          onChange={(e) => {
            setStartsOn(e.target.value);
            if (endsOn && endsOn < e.target.value) setEndsOn(e.target.value);
          }}
        />
      </label>
      <label>
        {t('Last day')}
        <input type="date" value={endsOn} min={startsOn} onChange={(e) => setEndsOn(e.target.value)} />
      </label>
      <div className="row">
        <button className="primary" disabled={!name.trim() || !startsOn || !endsOn}>
          {trip ? t('Save') : t('Add the trip')}
        </button>
        <button type="button" className="link" onClick={cancel}>
          {t('Cancel')}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

/**
 * Trips on Insights: each with its days and what it cost, and a way to add one. A trip tags the
 * payments of its days by itself.
 */
export function TripsCard() {
  const { data, reload } = useData<Trip[]>('/trips');
  const [adding, setAdding] = useState(false);
  if (!data) return null;
  return (
    <section className="card" id="insights-trips" data-trips>
      <h2>{t('Trips')}</h2>
      {data.length === 0 && !adding && (
        <p className="muted small">
          {t(
            'Going away? Add the trip with its days: what you pay on those days is counted for it by itself, and you see what the trip cost, per day and per category.',
          )}
        </p>
      )}
      {data.length > 0 && (
        <ul className="trips">
          {data.map((trip) => (
            <li key={trip.id}>
              <a className="plain trip-line" href={`#trips/${trip.id}`} data-trip={trip.tag}>
                <span>
                  <b>✈️ {trip.name}</b> {STATE[trip.state] && <span className="tag">{STATE[trip.state]}</span>}
                  <br />
                  <span className="muted small">
                    {when(trip)} · {plural(trip.days, '{n} day', '{n} days')}
                  </span>
                </span>
                <span className="trip-total">
                  <b>{money0(trip.total)}</b> ›
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <TripForm
          cancel={() => setAdding(false)}
          done={(trip) => {
            setAdding(false);
            reload();
            location.hash = `trips/${trip.id}`;
          }}
        />
      ) : (
        <button onClick={() => setAdding(true)}>{t('Add a trip')}</button>
      )}
    </section>
  );
}

/** One trip: what it cost, per day against a day at home, per category, per day, and its largest payments. */
export function TripPage({ id }: { id: string }) {
  const { data, error, reload } = useData<TripSummary>(`/trips/${id}`);
  const { error: failed, run } = useAction(() => (location.hash = 'insights/trips'));
  const [changing, setChanging] = useState(false);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">{t('Loading…')}</p>;
  const { trip } = data;
  const remove = () =>
    confirm(
      t('Remove the trip {name}? Its payments stay; only the tag #{tag} is taken off them.', {
        name: trip.name,
        tag: trip.tag,
      }),
    ) && run(api(`/trips/${id}`, { method: 'DELETE' }));
  const more = data.perDay != null && data.usualPerDay ? data.perDay / data.usualPerDay : null;
  return (
    <div className="trip-page" data-trip-page={trip.tag}>
      <p>
        <a href="#insights/trips">{t('‹ Insights')}</a>
      </p>
      <section className="card">
        <h1>
          ✈️ {trip.name} {STATE[trip.state] && <span className="tag">{STATE[trip.state]}</span>}
        </h1>
        <p className="muted">
          {when(trip)} · {plural(trip.days, '{n} day', '{n} days')} ·{' '}
          {plural(trip.count, '{n} payment with the tag #{tag}', '{n} payments with the tag #{tag}', { tag: trip.tag })}
        </p>
        <div className="stats three">
          <div className="stat">
            <span>{trip.state === 'over' ? t('The trip cost') : t('So far')}</span>
            <b>{money(trip.total)}</b>
            {data.before + data.after > 0 && (
              <small className="muted">
                {[
                  data.before > 0 && t('{amount} paid before', { amount: money0(data.before) }),
                  data.after > 0 && t('{amount} after', { amount: money0(data.after) }),
                ]
                  .filter(Boolean)
                  .join(', ')}
              </small>
            )}
          </div>
          {data.perDay != null && (
            <div className="stat">
              <span>{t('Per day there')}</span>
              <b>{money0(data.perDay)}</b>
              <small className="muted">{t('without what was paid before or after')}</small>
            </div>
          )}
          {data.usualPerDay != null && (
            <div className="stat">
              <span>{t('A day at home')}</span>
              <b>{money0(data.usualPerDay)}</b>
              <small className="muted">
                {more != null && more >= 1.15
                  ? more >= 2
                    ? t('the trip is {times} times that', {
                        times: more.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
                      })
                    : t('the trip is {percent}% more than that', { percent: Math.round((more - 1) * 100) })
                  : t('without fixed costs, over the weeks before')}
              </small>
            </div>
          )}
        </div>
        {changing ? (
          <TripForm
            trip={trip}
            cancel={() => setChanging(false)}
            done={() => {
              setChanging(false);
              reload();
            }}
          />
        ) : (
          <div className="row">
            <a className="button" href={`#transactions?tag=${encodeURIComponent(trip.tag)}`}>
              {t('See the payments')}
            </a>
            <button className="link" onClick={() => setChanging(true)}>
              {t('Change the days or the name')}
            </button>
            <button className="link" onClick={remove}>
              {t('Remove')}
            </button>
          </div>
        )}
        {failed && <p className="error">{failed}</p>}
      </section>
      {trip.count === 0 ? (
        <section className="card">
          <p className="muted">
            {trip.state === 'upcoming'
              ? t(
                  'Nothing paid for it yet. From {date} what you pay is counted for the trip by itself. Booked something already, a flight or a place to stay? Open that payment and give it the tag #{tag}.',
                  { date: dayLong(trip.startsOn), tag: trip.tag },
                )
              : t('No payments on these days. A payment that belongs to it gets the tag #{tag} on its own page.', {
                  tag: trip.tag,
                })}
          </p>
        </section>
      ) : (
        <div className="grid2">
          <section className="card">
            <h2>{t('Where it went')}</h2>
            <Ranked
              rows={data.categories.map((c) => ({
                id: c.categoryId,
                name: `${c.icon} ${c.category.split(' › ').pop()}`,
                value: c.amount,
              }))}
              format={money0}
            />
          </section>
          <section className="card">
            {data.byDay.length > 1 && (
              <>
                <h2>{t('Per day')}</h2>
                <Bars
                  data={data.byDay.map((d) => ({ label: day(d.day), value: d.amount, title: dayLong(d.day) }))}
                  format={money0}
                  height={170}
                />
              </>
            )}
            <h2>{t('Largest payments')}</h2>
            <ul className="trips">
              {data.payments.map((p) => (
                <li key={p.id}>
                  <a className="plain trip-line" href={`#transactions/${p.id}`}>
                    <span>
                      {p.name} <span className="muted small">· {day(p.day)}</span>
                    </span>
                    <b>{money(p.amount)}</b>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
      <p className="muted small">
        {t(
          'What you pay on the days of the trip gets the tag by itself, except fixed costs such as rent and subscriptions. Something that is not part of it? Take the tag off on the page of that payment and it stays off. Paid for the trip on another day? Give that payment the tag.',
        )}
      </p>
    </div>
  );
}
