import { useState } from 'react';
import type { Trip, TripSummary } from '@patpfm/api-contract';
import { api, day, dayLong, money, money0, todayIs } from './api';
import { Bars, Ranked } from './charts';
import { useAction, useData } from './usedata';

const STATE: Record<Trip['state'], string> = { upcoming: 'coming up', now: 'now', over: '' };
const when = (t: { startsOn: string; endsOn: string }) =>
  t.startsOn === t.endsOn
    ? `${day(t.startsOn)} ${t.endsOn.slice(0, 4)}`
    : `${day(t.startsOn)} – ${day(t.endsOn)} ${t.endsOn.slice(0, 4)}`;

/** The name and the days of a trip: to add one, or to change the one there is. */
function TripForm({ trip, done, cancel }: { trip?: Trip; done: (t: Trip) => void; cancel: () => void }) {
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
        Name
        <input value={name} maxLength={30} placeholder="Lisbon" autoFocus onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        First day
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
        Last day
        <input type="date" value={endsOn} min={startsOn} onChange={(e) => setEndsOn(e.target.value)} />
      </label>
      <div className="row">
        <button className="primary" disabled={!name.trim() || !startsOn || !endsOn}>
          {trip ? 'Save' : 'Add the trip'}
        </button>
        <button type="button" className="link" onClick={cancel}>
          Cancel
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
      <h2>Trips</h2>
      {data.length === 0 && !adding && (
        <p className="muted small">
          Going away? Add the trip with its days: what you pay on those days is counted for it by itself, and you see
          what the trip cost, per day and per category.
        </p>
      )}
      {data.length > 0 && (
        <ul className="trips">
          {data.map((t) => (
            <li key={t.id}>
              <a className="plain trip-line" href={`#trips/${t.id}`} data-trip={t.tag}>
                <span>
                  <b>✈️ {t.name}</b> {STATE[t.state] && <span className="tag">{STATE[t.state]}</span>}
                  <br />
                  <span className="muted small">
                    {when(t)} · {t.days} {t.days === 1 ? 'day' : 'days'}
                  </span>
                </span>
                <span className="trip-total">
                  <b>{money0(t.total)}</b> ›
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <TripForm
          cancel={() => setAdding(false)}
          done={(t) => {
            setAdding(false);
            reload();
            location.hash = `trips/${t.id}`;
          }}
        />
      ) : (
        <button onClick={() => setAdding(true)}>Add a trip</button>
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
  if (!data) return <p className="muted">Loading…</p>;
  const { trip: t } = data;
  const remove = () =>
    confirm(`Remove the trip ${t.name}? Its payments stay; only the tag #${t.tag} is taken off them.`) &&
    run(api(`/trips/${id}`, { method: 'DELETE' }));
  const more = data.perDay != null && data.usualPerDay ? data.perDay / data.usualPerDay : null;
  return (
    <div className="trip-page" data-trip-page={t.tag}>
      <p>
        <a href="#insights/trips">‹ Insights</a>
      </p>
      <section className="card">
        <h1>
          ✈️ {t.name} {STATE[t.state] && <span className="tag">{STATE[t.state]}</span>}
        </h1>
        <p className="muted">
          {when(t)} · {t.days} {t.days === 1 ? 'day' : 'days'} · {t.count} {t.count === 1 ? 'payment' : 'payments'} with
          the tag #{t.tag}
        </p>
        <div className="stats three">
          <div className="stat">
            <span>{t.state === 'over' ? 'The trip cost' : 'So far'}</span>
            <b>{money(t.total)}</b>
            {data.before + data.after > 0 && (
              <small className="muted">
                {data.before > 0 && `${money0(data.before)} paid before`}
                {data.before > 0 && data.after > 0 && ', '}
                {data.after > 0 && `${money0(data.after)} after`}
              </small>
            )}
          </div>
          {data.perDay != null && (
            <div className="stat">
              <span>Per day there</span>
              <b>{money0(data.perDay)}</b>
              <small className="muted">without what was paid before or after</small>
            </div>
          )}
          {data.usualPerDay != null && (
            <div className="stat">
              <span>A day at home</span>
              <b>{money0(data.usualPerDay)}</b>
              <small className="muted">
                {more != null && more >= 1.15
                  ? `the trip is ${more >= 2 ? `${more.toFixed(1)} times` : `${Math.round((more - 1) * 100)}% more than`} that`
                  : 'without fixed costs, over the weeks before'}
              </small>
            </div>
          )}
        </div>
        {changing ? (
          <TripForm
            trip={t}
            cancel={() => setChanging(false)}
            done={() => {
              setChanging(false);
              reload();
            }}
          />
        ) : (
          <div className="row">
            <a className="button" href={`#transactions?tag=${encodeURIComponent(t.tag)}`}>
              See the payments
            </a>
            <button className="link" onClick={() => setChanging(true)}>
              Change the days or the name
            </button>
            <button className="link" onClick={remove}>
              Remove
            </button>
          </div>
        )}
        {failed && <p className="error">{failed}</p>}
      </section>
      {t.count === 0 ? (
        <section className="card">
          <p className="muted">
            {t.state === 'upcoming'
              ? `Nothing paid for it yet. From ${dayLong(t.startsOn)} what you pay is counted for the trip by itself. Booked something already, a flight or a place to stay? Open that payment and give it the tag #${t.tag}.`
              : `No payments on these days. A payment that belongs to it gets the tag #${t.tag} on its own page.`}
          </p>
        </section>
      ) : (
        <div className="grid2">
          <section className="card">
            <h2>Where it went</h2>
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
                <h2>Per day</h2>
                <Bars
                  data={data.byDay.map((d) => ({ label: day(d.day), value: d.amount, title: dayLong(d.day) }))}
                  format={money0}
                  height={170}
                />
              </>
            )}
            <h2>Largest payments</h2>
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
        What you pay on the days of the trip gets the tag by itself, except fixed costs such as rent and subscriptions.
        Something that is not part of it? Take the tag off on the page of that payment and it stays off. Paid for the
        trip on another day? Give that payment the tag.
      </p>
    </div>
  );
}
