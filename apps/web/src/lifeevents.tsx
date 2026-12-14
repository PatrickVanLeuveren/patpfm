import { useState } from 'react';
import type { LifeEventView } from '@patpfm/api-contract';
import { api, dayLong } from './api';
import { useData } from './usedata';

const ICON: Record<string, string> = { home_bought: '🏡' };

/**
 * Life events on Picture: the app's question when the bank data shows signs of a bought home, a way
 * to say it yourself, and what happened. A bought home leads into adding the mortgage.
 */
export function LifeEvents({ hasMortgage }: { hasMortgage: boolean }) {
  const { data, reload } = useData<{ events: LifeEventView[] }>('/life-events');
  const [telling, setTelling] = useState(false);
  const [on, setOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [error, setError] = useState('');
  if (!data) return null;
  const asked = data.events.filter((e) => e.state === 'asked');
  const happened = data.events.filter((e) => e.state === 'confirmed');
  const toMortgage = () => {
    window.dispatchEvent(new Event('products-changed'));
    location.hash = '#mortgage';
  };
  const answer = (id: string, state: 'confirmed' | 'dismissed') =>
    api(`/life-events/${id}`, { method: 'PATCH', body: { state } })
      .then(() => (state === 'confirmed' && !hasMortgage ? toMortgage() : reload()))
      .catch((e) => setError(e.message));
  const tell = () =>
    api('/life-events', { method: 'POST', body: { kind: 'home_bought', on } })
      .then(() => (hasMortgage ? (setTelling(false), reload()) : toMortgage()))
      .catch((e) => setError(e.message));
  return (
    <section className="card life-events" data-life-events>
      <h2>Life events</h2>
      {asked.map((e) => (
        <div key={e.id} className="life-ask" data-life-ask={e.kind}>
          <h3>🏡 Did you buy a home?</h3>
          <p>
            {e.evidence} If you did, add your mortgage: the app then shows what is left to repay and warns you before
            your payment changes.
          </p>
          <div className="row">
            <button className="primary" data-life-yes onClick={() => answer(e.id, 'confirmed')}>
              {hasMortgage ? 'Yes' : 'Yes, add my mortgage'}
            </button>
            <button data-life-no onClick={() => answer(e.id, 'dismissed')}>
              No
            </button>
          </div>
        </div>
      ))}
      {happened.length > 0 && (
        <ul className="plain-list life-list">
          {happened.map((e) => (
            <li key={e.id}>
              {ICON[e.kind] ?? '•'} {e.label} <span className="muted small">· {dayLong(e.on)}</span>
              {e.kind === 'home_bought' && !hasMortgage && (
                <>
                  {' '}
                  <a className="small" href="#mortgage">
                    Add your mortgage ›
                  </a>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {telling ? (
        <form
          className="life-tell"
          onSubmit={(ev) => {
            ev.preventDefault();
            tell();
          }}
        >
          <label>
            🏡 We bought a home on
            <input type="date" value={on} onChange={(ev) => setOn(ev.target.value)} required />
          </label>
          <div className="row">
            <button className="primary" data-life-tell>
              {hasMortgage ? 'Save' : 'Next: add the mortgage'}
            </button>
            <button type="button" onClick={() => setTelling(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <p className="muted small">
          Something changed?{' '}
          <button className="link" data-life-start onClick={() => setTelling(true)}>
            🏡 We bought a home
          </button>
        </p>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
