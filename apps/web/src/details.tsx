import { useState } from 'react';
import { api, money } from './api';

const dateYear = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
const ORDER: Record<string, string> = { payment_order: 'a payment order', direct_debit: 'a direct debit' };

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
  const where =
    order?.origin === 'app' ? (
      <>
        under{' '}
        <a className="link" href="#pay">
          Pay, Scheduled
        </a>
      </>
    ) : (
      'at your bank'
    );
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
      Your bank has {ORDER[bank.kind] ?? 'an order'} for this
      {bank.toAccount
        ? out
          ? ` to your ${bank.toAccount}`
          : ` from your ${bank.fromAccount}`
        : bank.counterparty
          ? ` to ${bank.counterparty}`
          : ''}
      {bank.endDate ? (
        <>
          , with its last payment on <b>{dateYear(bank.endDate)}</b>
        </>
      ) : (
        ', without an end date'
      )}
      .
    </p>
  );

  if (editing)
    return (
      <form className="card pattern-details" data-pattern-details="form" onSubmit={save}>
        <h2>About this {out ? 'payment' : 'income'}</h2>
        <p className="muted">Only you see this. The bank shows who is paid, not what it is for or when it stops.</p>
        <div className="mortgage-fields">
          <label>
            What it is for <span className="muted small">(optional)</span>
            <input
              className={bad('purpose')}
              maxLength={60}
              placeholder={out ? 'Solar panels, paying back a loan …' : 'Rent from the attic room …'}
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
              Last {out ? 'payment' : 'time it comes'} <span className="muted small">(optional)</span>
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
            The last payment comes from the {order.origin === 'app' ? 'payment you scheduled' : 'payment order'}
            {order.endDate ? (
              <>
                : <b>{dateYear(order.endDate)}</b>
              </>
            ) : (
              ', which has no end date'
            )}
            . Change it {where}.
          </p>
        )}
        {!order && bank?.endDate && (
          <p className="muted small">
            Leave the date empty to use your bank's date, {dateYear(bank.endDate)}. A date of your own comes first.
          </p>
        )}
        {error && <p className="error">{error.text}</p>}
        <div className="row">
          <button className="primary">Save</button>
          <button type="button" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </div>
      </form>
    );

  if (!s.purpose && !s.endDate)
    return (
      <div className="pattern-ask" data-pattern-details="empty">
        {bankLine}
        <p className="muted small">
          {order ? 'What is it for?' : 'What is it for, and does it stop one day?'}{' '}
          <button className="link" onClick={open} data-pattern-edit>
            {order ? 'Add what it is for' : 'Add what it is for or a last payment'}
          </button>
        </p>
      </div>
    );

  const ended = s.endDate && s.upcoming.length === 0;
  return (
    <section className="card pattern-details" data-pattern-details="card">
      <div className="row between">
        <h2>About this {out ? 'payment' : 'income'}</h2>
        <button onClick={open} data-pattern-edit>
          Change
        </button>
      </div>
      <dl className="how">
        {s.purpose && (
          <div>
            <dt>For</dt>
            <dd>
              <b data-pattern-purpose-shown>{s.purpose}</b>
            </dd>
          </div>
        )}
        {s.endDate && (
          <div>
            <dt>{ended ? 'Ended' : 'Last one'}</dt>
            <dd>
              <b>{dateYear(s.endDate)}</b>{' '}
              <span className="muted small">
                {order
                  ? order.origin === 'app'
                    ? '· from the payment you scheduled'
                    : '· from the payment order at your bank'
                  : s.endSource === 'bank'
                    ? '· from your bank'
                    : '· set by you'}
              </span>
              {!ended && (
                <div className="muted small">
                  Until then it counts once in your outlook and free to spend
                  {out
                    ? `; after that ${money(order?.amount ?? s.amount)} ${(order?.cadence ?? s.cadence) === 'monthly' ? 'a month' : 'each time'} stays with you.`
                    : ', and not after it.'}
                </div>
              )}
            </dd>
          </div>
        )}
      </dl>
      {order && !s.endDate && (
        <p className="muted small" data-pattern-bank>
          It comes from {order.origin === 'app' ? 'a payment you scheduled' : 'a payment order at your bank'}, without
          an end date. Change it {where}.
        </p>
      )}
      {!order && s.endSource !== 'bank' && bankLine}
    </section>
  );
}
