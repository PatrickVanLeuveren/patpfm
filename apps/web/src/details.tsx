import { useState } from 'react';
import { api, money } from './api';
import { locale, rich, t } from './i18n';

const dateYear = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
const ORDER: Record<string, string> = {
  payment_order: t('a payment order'),
  direct_debit: t('a direct debit'),
};

/**
 * What a recurring pattern is for and when it ends. Bank data shows neither: the user names it
 * ("Solar panels") and gives the last payment. A payment order at the bank brings its own end date;
 * the user's date wins over it.
 */
export function PatternDetails({ s, reload }: { s: any; reload: () => void }) {
  const [editing, setEditing] = useState(false);
  const [purpose, setPurpose] = useState<string>(s.purpose ?? '');
  const [end, setEnd] = useState<string>(s.endSource === 'user' ? (s.endDate ?? '') : '');
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const bank = s.bankOrder;
  const out = s.direction === 'out';
  // A payment order (at the bank, or scheduled under Pay) comes before the detection, its last date too.
  const order = bank?.kind === 'payment_order' ? bank : null;
  const parts = {
    a: (text: React.ReactNode) => (
      <a className="link" href="#pay">
        {text}
      </a>
    ),
    b: (text: React.ReactNode) => <b>{text}</b>,
  };
  const open = () => {
    setPurpose(s.purpose ?? '');
    setEnd(s.endSource === 'user' ? (s.endDate ?? '') : '');
    setError(null);
    setEditing(true);
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    api(`/recurring/${s.id}`, {
      method: 'PATCH',
      body: order ? { purpose: purpose.trim() || null } : { purpose: purpose.trim() || null, endDate: end || null },
    })
      .then(() => {
        setEditing(false);
        reload();
      })
      .catch((x) => setError({ text: x.message, field: x.field }));
  };
  const bad = (k: string) => (error?.field === k ? 'bad' : '');
  const bankLine = bank && (
    <p className="muted small" data-pattern-bank>
      {rich(
        bank.endDate
          ? bank.toAccount
            ? out
              ? 'Your bank has {order} for this to your {account}, with its last payment on <b>{date}</b>.'
              : 'Your bank has {order} for this from your {account}, with its last payment on <b>{date}</b>.'
            : bank.counterparty
              ? 'Your bank has {order} for this to {account}, with its last payment on <b>{date}</b>.'
              : 'Your bank has {order} for this, with its last payment on <b>{date}</b>.'
          : bank.toAccount
            ? out
              ? 'Your bank has {order} for this to your {account}, without an end date.'
              : 'Your bank has {order} for this from your {account}, without an end date.'
            : bank.counterparty
              ? 'Your bank has {order} for this to {account}, without an end date.'
              : 'Your bank has {order} for this, without an end date.',
        {
          ...parts,
          order: ORDER[bank.kind] ?? t('an order'),
          account: bank.toAccount ? (out ? bank.toAccount : bank.fromAccount) : bank.counterparty,
          date: bank.endDate ? dateYear(bank.endDate) : '',
        },
      )}
    </p>
  );

  if (editing)
    return (
      <form className="card pattern-details" data-pattern-details="form" onSubmit={save}>
        <h2>{out ? t('About this payment') : t('About this income')}</h2>
        <p className="muted">
          {t('Only you see this. The bank shows who is paid, not what it is for or when it stops.')}
        </p>
        <div className="mortgage-fields">
          <label>
            {rich('What it is for <small>(optional)</small>', {
              small: (text) => <span className="muted small">{text}</span>,
            })}
            <input
              className={bad('purpose')}
              maxLength={60}
              placeholder={out ? t('Solar panels, paying back a loan …') : t('Rent from the attic room …')}
              value={purpose}
              onChange={(e) => {
                setPurpose(e.target.value);
                setError(null);
              }}
              data-pattern-purpose
            />
          </label>
          {!order && (
            <label>
              {rich(out ? 'Last payment <small>(optional)</small>' : 'Last time it comes <small>(optional)</small>', {
                small: (text) => <span className="muted small">{text}</span>,
              })}
              <input
                className={bad('endDate')}
                type="date"
                value={end}
                onChange={(e) => {
                  setEnd(e.target.value);
                  setError(null);
                }}
                data-pattern-end
              />
            </label>
          )}
        </div>
        {order && (
          <p className="muted small" data-pattern-order-end>
            {rich(
              order.origin === 'app'
                ? order.endDate
                  ? 'The last payment comes from the payment you scheduled: <b>{date}</b>. Change it under <a>Pay, Scheduled</a>.'
                  : 'The last payment comes from the payment you scheduled, which has no end date. Change it under <a>Pay, Scheduled</a>.'
                : order.endDate
                  ? 'The last payment comes from the payment order: <b>{date}</b>. Change it at your bank.'
                  : 'The last payment comes from the payment order, which has no end date. Change it at your bank.',
              { ...parts, date: order.endDate ? dateYear(order.endDate) : '' },
            )}
          </p>
        )}
        {!order && bank?.endDate && (
          <p className="muted small">
            {t("Leave the date empty to use your bank's date, {date}. A date of your own comes first.", {
              date: dateYear(bank.endDate),
            })}
          </p>
        )}
        {error && <p className="error">{error.text}</p>}
        <div className="row">
          <button className="primary">{t('Save')}</button>
          <button type="button" onClick={() => setEditing(false)}>
            {t('Cancel')}
          </button>
        </div>
      </form>
    );

  if (!s.purpose && !s.endDate)
    return (
      <div className="pattern-ask" data-pattern-details="empty">
        {bankLine}
        <p className="muted small">
          {order ? t('What is it for?') : t('What is it for, and does it stop one day?')}{' '}
          <button className="link" onClick={open} data-pattern-edit>
            {order ? t('Add what it is for') : t('Add what it is for or a last payment')}
          </button>
        </p>
      </div>
    );

  const ended = s.endDate && s.upcoming.length === 0;
  return (
    <section className="card pattern-details" data-pattern-details="card">
      <div className="row between">
        <h2>{out ? t('About this payment') : t('About this income')}</h2>
        <button onClick={open} data-pattern-edit>
          {t('Change')}
        </button>
      </div>
      <dl className="how">
        {s.purpose && (
          <div>
            <dt>{t('For')}</dt>
            <dd>
              <b data-pattern-purpose-shown>{s.purpose}</b>
            </dd>
          </div>
        )}
        {s.endDate && (
          <div>
            <dt>{ended ? t('Ended') : t('Last one')}</dt>
            <dd>
              <b>{dateYear(s.endDate)}</b>{' '}
              <span className="muted small">
                {order
                  ? order.origin === 'app'
                    ? t('· from the payment you scheduled')
                    : t('· from the payment order at your bank')
                  : s.endSource === 'bank'
                    ? t('· from your bank')
                    : t('· set by you')}
              </span>
              {!ended && (
                <div className="muted small">
                  {out
                    ? (order?.cadence ?? s.cadence) === 'monthly'
                      ? t(
                          'Until then it counts once in your outlook and free to spend; after that {amount} a month stays with you.',
                          { amount: money(order?.amount ?? s.amount) },
                        )
                      : t(
                          'Until then it counts once in your outlook and free to spend; after that {amount} each time stays with you.',
                          { amount: money(order?.amount ?? s.amount) },
                        )
                    : t('Until then it counts once in your outlook and free to spend, and not after it.')}
                </div>
              )}
            </dd>
          </div>
        )}
      </dl>
      {order && !s.endDate && (
        <p className="muted small" data-pattern-bank>
          {rich(
            order.origin === 'app'
              ? 'It comes from a payment you scheduled, without an end date. Change it under <a>Pay, Scheduled</a>.'
              : 'It comes from a payment order at your bank, without an end date. Change it at your bank.',
            parts,
          )}
        </p>
      )}
      {!order && s.endSource !== 'bank' && bankLine}
    </section>
  );
}
