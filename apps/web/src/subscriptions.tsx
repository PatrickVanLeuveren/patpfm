import { useState } from 'react';
import type { SubscriptionsAnswer, SubscriptionView, TrialView } from '@patpfm/api-contract';
import { api, day, money, money0, todayIs } from './api';
import { CADENCE } from './cadence';
import { locale, plural, rich, t } from './i18n';
import { useAction, useData } from './usedata';

const euros = (v: string) => Math.round(Number(String(v).replace(',', '.')) * 100);

/** One subscription: what it costs, the question whether it is still used, and how to cancel it. */
function Row({ s, changed }: { s: SubscriptionView; changed: () => void }) {
  const [how, setHow] = useState(false);
  const { error, run } = useAction(changed);
  const say = (body: { used?: 'yes' | 'no'; cancelled?: boolean }) =>
    run(api(`/subscriptions/${s.id}`, { method: 'PUT', body }));
  return (
    <tr data-subscription={s.name}>
      <td>
        <span className="ava inline">{s.icon}</span>
        <a className="plain" href={`#recurring/${s.id}`}>
          <b>{s.name}</b>
        </a>
        <div className="muted small">
          {t('{cadence} since {date} · paid {n}×', { cadence: CADENCE[s.cadence], date: day(s.since), n: s.payments })}
        </div>
        {s.price && (
          <div className="small">
            {rich('<tag>price went up</tag> {from} → <b>{to}</b> on {date} (+{pct}%)', {
              tag: (text) => <span className="status warn">{text}</span>,
              b: (text) => <b>{text}</b>,
              from: money(s.price.from),
              to: money(s.price.to),
              date: day(s.price.date),
              pct: Number(s.price.pct).toLocaleString(locale),
            })}
          </div>
        )}
        {s.cancelledOn ? (
          <div className="small subs-say" data-subscription-cancelled>
            <span className="status">{t('cancelled on {date}', { date: day(s.cancelledOn) })}</span>
            {s.paidAfterCancel ? (
              <span className="error">
                {t('Still collected {amount} on {date}: ask them for the confirmation of your cancellation.', {
                  amount: money(s.paidAfterCancel.amount),
                  date: day(s.paidAfterCancel.date),
                })}
              </span>
            ) : (
              <span className="muted">{t('The app tells you when it is collected again all the same.')}</span>
            )}
            <button className="link" onClick={() => say({ cancelled: false })}>
              {t('Not cancelled after all')}
            </button>
          </div>
        ) : (
          <div className="small subs-say">
            {s.ask ? (
              <span data-subscription-ask>
                {t('Do you still use this?')}{' '}
                <button className="chip" onClick={() => say({ used: 'yes' })}>
                  {t('Yes')}
                </button>{' '}
                <button className="chip" onClick={() => say({ used: 'no' })}>
                  {t('Not really')}
                </button>
              </span>
            ) : s.used === 'no' ? (
              <span data-subscription-unused>
                <span className="status warn">{t('not used')}</span>
                {t('Cancelling saves {amount} a year.', { amount: money0(s.perYear) })}{' '}
                <button className="link" onClick={() => say({ used: 'yes' })}>
                  {t('I do use it')}
                </button>
              </span>
            ) : null}
            <button className="link" onClick={() => setHow(!how)} aria-expanded={how} data-subscription-how>
              {how ? t('Hide how to cancel') : t('How to cancel')}
            </button>
          </div>
        )}
        {how && !s.cancelledOn && (
          <div className="subs-how small" data-subscription-steps>
            <ol>
              {s.cancel.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <button onClick={() => say({ cancelled: true })}>{t('I cancelled it')}</button>
          </div>
        )}
        {error && <div className="error small">{error}</div>}
      </td>
      <td className="num">
        <b>{money(s.amount)}</b>
        <div className="muted small">{t('{amount} a year', { amount: money0(s.perYear) })}</div>
      </td>
    </tr>
  );
}

const ends = (x: TrialView) =>
  x.daysLeft < 0
    ? t('ended on {date}', { date: day(x.endsOn) })
    : x.daysLeft === 0
      ? t('ends today')
      : plural(x.daysLeft, 'ends on {date}, in {n} day', 'ends on {date}, in {n} days', { date: day(x.endsOn) });

/** The free trials: when each ends and what it costs after that, and the form to add one. */
function Trials({ trials, changed }: { trials: TrialView[]; changed: () => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', endsOn: '', amount: '', cadence: 'monthly' });
  const { error, run } = useAction(changed);
  const add = () =>
    run(
      api('/subscriptions/trials', {
        method: 'POST',
        body: { name: f.name, endsOn: f.endsOn, amount: euros(f.amount), cadence: f.cadence },
      }).then(() => {
        setOpen(false);
        setF({ name: '', endsOn: '', amount: '', cadence: 'monthly' });
      }),
    );
  return (
    <div className="subs-trials" data-trials>
      <h3>{t('Free trials')}</h3>
      {trials.length === 0 && !open && (
        <p className="muted small">
          {t(
            'Trying something for free? Add it here and the app reminds you three days before it starts to cost money.',
          )}
        </p>
      )}
      <ul className="plain-list">
        {trials.map((x) => (
          <li key={x.id} className="row between" data-trial={x.name}>
            <span>
              <b>{x.name}</b>{' '}
              <span className={x.daysLeft >= 0 && x.daysLeft <= 3 ? 'status warn' : 'muted small'}>{ends(x)}</span>
              <div className="muted small">
                {x.cadence === 'yearly'
                  ? t('then {amount} a year', { amount: money(x.amount) })
                  : t('then {amount} a month, {year} a year', { amount: money(x.amount), year: money0(x.perYear) })}
              </div>
            </span>
            <button
              className="link"
              onClick={() => run(api(`/subscriptions/trials/${x.id}`, { method: 'DELETE' }))}
              aria-label={t('Remove the trial of {name}', { name: x.name })}
            >
              {t('Remove')}
            </button>
          </li>
        ))}
      </ul>
      {open ? (
        <div className="form-row wrap" data-trial-form>
          <label>
            {t('What')}
            <input value={f.name} maxLength={40} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </label>
          <label>
            {t('Trial ends on')}
            <input
              type="date"
              min={todayIs()}
              value={f.endsOn}
              onChange={(e) => setF({ ...f, endsOn: e.target.value })}
            />
          </label>
          <label>
            {t('Costs after that')}
            <input
              inputMode="decimal"
              placeholder="9,99"
              value={f.amount}
              onChange={(e) => setF({ ...f, amount: e.target.value })}
            />
          </label>
          <label>
            {t('Each')}
            <select value={f.cadence} onChange={(e) => setF({ ...f, cadence: e.target.value })}>
              <option value="monthly">{t('month')}</option>
              <option value="yearly">{t('year')}</option>
            </select>
          </label>
          <button className="primary" disabled={!f.name.trim() || !f.endsOn || !(euros(f.amount) > 0)} onClick={add}>
            {t('Add')}
          </button>
          <button onClick={() => setOpen(false)}>{t('Cancel')}</button>
        </div>
      ) : (
        <button onClick={() => setOpen(true)} data-trial-add>
          {t('+ Add a free trial')}
        </button>
      )}
      {error && <div className="error small">{error}</div>}
    </div>
  );
}

/** What the repeating services cost together, which raised their price, which you no longer use, and your free trials. */
export function Subscriptions() {
  const { data, reload } = useData<SubscriptionsAnswer>('/subscriptions');
  if (!data) return null;
  return (
    <section className="card subs" data-subscriptions>
      <div className="row between">
        <h2>{t('Subscriptions')}</h2>
        {data.subscriptions.length > 0 && (
          <div className="right">
            {rich('<b>{amount}</b> <small>a year</small>', {
              b: (text) => <b className="subs-total">{text}</b>,
              small: (text) => <span className="muted">{text}</span>,
              amount: money0(data.perYear),
            })}
            <div className="muted small">
              {data.shareOfIncome !== null
                ? t('{amount} a month · {share}% of your income', {
                    amount: money0(data.perMonth),
                    share: Number(data.shareOfIncome).toLocaleString(locale),
                  })
                : t('{amount} a month', { amount: money0(data.perMonth) })}
            </div>
          </div>
        )}
      </div>
      {data.subscriptions.length > 0 && (
        <>
          <p className="muted small">
            {t(
              'The repeating payments for services, most expensive per year first. A price rise is flagged when the price had been steady before. Say which ones you still use: the app cannot see that.',
            )}
          </p>
          {data.unused.count > 0 && (
            <p className="subs-unused" data-subscriptions-unused>
              {plural(
                data.unused.count,
                'You no longer use {n} of them: cancelling it saves {amount} a year.',
                'You no longer use {n} of them: cancelling them saves {amount} a year.',
                { amount: money0(data.unused.perYear) },
              )}
            </p>
          )}
          <table className="plain subs-table">
            <tbody>
              {data.subscriptions.map((s) => (
                <Row key={s.id} s={s} changed={reload} />
              ))}
            </tbody>
          </table>
        </>
      )}
      <Trials trials={data.trials} changed={reload} />
    </section>
  );
}
