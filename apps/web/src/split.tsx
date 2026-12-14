import { useState } from 'react';
import { addDaysTo, api, day, money, todayIs } from './api';
import { useData } from './usedata';
import { payLink } from './paylink';

const euros = (s: string) => {
  const v = s.replace(/[\s€]/g, ''),
    cents = /[.,]\d{1,2}$/.test(v) ? v.split(/[.,]/).pop()!.padEnd(2, '0') : '';
  return (
    Number((cents ? v.slice(0, v.length - v.split(/[.,]/).pop()!.length - 1) : v).replace(/[.,]/g, '')) * 100 +
    Number(cents || 0)
  );
};
const asEuros = (c: number) => (c / 100).toFixed(2);
const inDays = (n: number) => addDaysTo(todayIs(), n);
const STATUS: Record<string, string> = { open: 'to come', paid: 'paid back', forgiven: 'let go' };

/** The text the user sends to ask for a share: the app never contacts anyone itself. */
export const reminderText = (
  s: {
    name: string;
    amount: number;
    what: string;
    paidOn: string;
    payTo?: string | null;
    link?: { url: string | null; fromName: string } | null;
  },
  me?: string | null,
) => {
  const name = s.link?.url ? s.link.fromName : me;
  return `Hi ${s.name.split(' ')[0]}, a friendly reminder: your share of ${s.what} (${day(s.paidOn)}) is ${money(s.amount)}.${s.payTo ? ` Could you pay it to ${s.payTo}${name ? ` (${name})` : ''}?` : ' Could you pay it back to me?'}${s.link?.url ? ` The details: ${s.link.url}` : ''} Thanks!`;
};

/**
 * A link with the reminder: anyone with it sees the amount, the account and what it was for. Someone
 * who uses the app can add it to theirs. Opening it tells you nothing; only whether they added it,
 * if they chose to let you see that.
 */
function RequestLink({ s, me, reload }: { s: any; me: string | null; reload: () => void }) {
  const [name, setName] = useState<string>(s.link?.fromName ?? me ?? '');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  if (!s.payTo) return null;
  const make = () =>
    api(`/payment-requests/${s.id}/link`, { method: 'POST', body: { fromName: name } })
      .then(() => {
        setError('');
        reload();
      })
      .catch((e) => setError(e.message));
  const withdraw = () =>
    confirm(
      'Withdraw the link? The page then says the request is closed, and it stops in the app of whoever added it.',
    ) && api(`/payment-requests/${s.id}/link`, { method: 'DELETE' }).then(reload);
  const l = s.link;
  if (!l?.url)
    return (
      <div className="request-link" data-request-link="none">
        <p className="muted small">
          Add a link to the reminder: it shows the amount, your account number and what it was for. If{' '}
          {s.name.split(' ')[0]} uses this app too, they can add it to theirs, with a reminder from their own app.
        </p>
        <div className="row">
          <label className="small">
            Your name on it{' '}
            <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} data-link-name />
          </label>
          <button onClick={make} disabled={!name.trim()} data-link-make>
            {l ? 'Open the link again' : 'Add a link'}
          </button>
        </div>
        {error && <p className="error small">{error}</p>}
      </div>
    );
  return (
    <div className="request-link" data-request-link="open">
      <p className="small">
        Link{' '}
        <span className="muted">
          · made {day(l.createdAt.slice(0, 10))}
          {l.addedAt ? '' : '. You only see whether they added it to their app, if they let you'}
        </span>
        {l.addedAt && (
          <span className="status good" data-link-added>
            in their app since {day(l.addedAt.slice(0, 10))}
          </span>
        )}
      </p>
      <div className="row link-row">
        <input readOnly value={l.url} onFocus={(e) => e.target.select()} aria-label="The request link" data-link-url />
        <button
          onClick={() =>
            navigator.clipboard
              ?.writeText(l.url)
              .then(() => setCopied(true))
              .catch(() => {})
          }
        >
          Copy link
        </button>
        <button className="link" onClick={withdraw} data-link-withdraw>
          Withdraw
        </button>
        {copied && <span className="muted small">Copied</span>}
      </div>
    </div>
  );
}

/**
 * Split a payment you made: who pays you back how much and by when. Only your own share counts in
 * your categories; the rest is expected back and shows in the outlook until it comes in.
 */
export function SplitCard({ t, reload }: { t: any; reload: () => void }) {
  const [editing, setEditing] = useState(false);
  if (t.amount >= 0 || t.internal)
    return t.paysBackShare ? (
      <section className="card" data-split="repayment">
        <h2>Paid back to you</h2>
        <p className="muted">
          This paid back a share of a payment you split, so it is not counted as income. See{' '}
          <a href="#pay">Pay → Owed to you</a>.
        </p>
      </section>
    ) : null;
  const shares: any[] = t.shares ?? [];
  const total = -t.amount,
    own = total - t.sharedOut;
  if (editing)
    return (
      <SplitForm
        t={t}
        onDone={() => {
          setEditing(false);
          reload();
        }}
        onBack={() => setEditing(false)}
      />
    );
  if (!shares.length)
    return (
      <section className="card split" data-split="offer">
        <h2>Paid for others too?</h2>
        <p className="muted">
          Split this payment: only your own share counts in your categories, and what the others owe you shows as
          expected back until it comes in.
        </p>
        <button onClick={() => setEditing(true)} data-split-start>
          Split this payment
        </button>
      </section>
    );
  const remove = () =>
    confirm('Remove the split? The shares that were not paid back go, and the whole payment counts as yours again.') &&
    api(`/transactions/${t.id}/split`, { method: 'DELETE' }).then(reload);
  return (
    <section className="card split" data-split="shares">
      <h2>Split payment</h2>
      <table className="facts-table">
        <tbody>
          <tr>
            <td>Your share</td>
            <td className="right">
              <b>{money(own)}</b>{' '}
              <span className="muted small">
                of {money(total)}: this counts in {t.category}
              </span>
            </td>
          </tr>
          {shares.map((s) => (
            <tr key={s.id} data-share={s.status}>
              <td>{s.name}</td>
              <td className="right">
                {money(s.amount)}{' '}
                <span className={`status ${s.status === 'paid' ? 'good' : s.status === 'open' ? '' : 'warn'}`}>
                  {STATUS[s.status]}
                </span>
                <div className="muted small">
                  {s.status === 'open'
                    ? `expected back by ${day(s.expectedOn)}`
                    : s.status === 'paid'
                      ? `on ${day(s.settledOn)}${s.settledTransactionId ? '' : ', another way'}`
                      : 'counts as your own spending'}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row">
        <button onClick={() => setEditing(true)}>Change</button>
        <a className="button" href="#pay">
          Owed to you
        </a>
        <button className="link" onClick={remove}>
          Remove split
        </button>
      </div>
    </section>
  );
}

function SplitForm({ t, onDone, onBack }: { t: any; onDone: () => void; onBack: () => void }) {
  const total = -t.amount;
  const settled = (t.shares ?? []).filter((s: any) => s.status === 'paid');
  const room = total - settled.reduce((a: number, s: any) => a + s.amount, 0);
  const start = (t.shares ?? []).filter((s: any) => s.status !== 'paid');
  const [rows, setRows] = useState<{ name: string; amount: string; iban: string }[]>(
    start.length
      ? start.map((s: any) => ({ name: s.name, amount: asEuros(s.amount), iban: s.iban ?? '' }))
      : [{ name: '', amount: asEuros(Math.floor(room / 2)), iban: '' }],
  );
  const [by, setBy] = useState(start[0]?.expectedOn ?? inDays(7));
  const [note, setNote] = useState(start[0]?.note ?? '');
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const sum = rows.reduce((a, r) => a + (euros(r.amount) || 0), 0);
  const set = (i: number, k: 'name' | 'amount' | 'iban', v: string) => {
    setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
    setError(null);
  };
  /** Everyone pays the same, you included; the cents left over are yours. */
  const equal = () => {
    const each = Math.floor(room / (rows.length + 1));
    setRows(rows.map((r) => ({ ...r, amount: asEuros(each) })));
    setError(null);
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const shares = rows.map((r) => ({ name: r.name, amount: euros(r.amount), iban: r.iban.trim() || undefined }));
    api(`/transactions/${t.id}/split`, {
      method: 'PUT',
      body: { shares, expectedOn: by, note: note.trim() || undefined },
    })
      .then(onDone)
      .catch((x) => setError({ text: x.message, field: x.field }));
  };
  const bad = (f: string) => (error?.field === f ? 'bad' : '');
  return (
    <form className="card split-form" data-split="form" onSubmit={save}>
      <h2>Split {money(total)}</h2>
      <p className="muted small">
        Who pays you back, and how much?{' '}
        {settled.length > 0 &&
          `${settled.map((s: any) => s.name).join(', ')} already paid back and stay${settled.length === 1 ? 's' : ''} as is.`}
      </p>
      {rows.map((r, i) => (
        <div className="split-row" key={i}>
          <input
            className={bad(`shares[${i}].name`)}
            placeholder="Name"
            value={r.name}
            onChange={(e) => set(i, 'name', e.target.value)}
            aria-label={`Person ${i + 1}`}
            required
          />
          <input
            className={bad(`shares[${i}].amount`)}
            inputMode="decimal"
            value={r.amount}
            onChange={(e) => set(i, 'amount', e.target.value)}
            aria-label={`Amount for person ${i + 1}`}
            required
          />
          <input
            className={bad(`shares[${i}].iban`)}
            placeholder="Their IBAN (optional)"
            value={r.iban}
            onChange={(e) => set(i, 'iban', e.target.value)}
            aria-label={`IBAN of person ${i + 1}`}
          />
          {rows.length > 1 && (
            <button
              type="button"
              className="link"
              onClick={() => setRows(rows.filter((_, j) => j !== i))}
              aria-label={`Remove person ${i + 1}`}
            >
              ×
            </button>
          )}
        </div>
      ))}
      <div className="row">
        <button type="button" onClick={() => setRows([...rows, { name: '', amount: '0.00', iban: '' }])} data-split-add>
          + Person
        </button>
        <button type="button" onClick={equal} data-split-equal>
          Split equally with me
        </button>
      </div>
      <div className="split-meta">
        <label>
          What for
          <input
            placeholder={t.merchant && t.merchant !== 'Unknown' ? t.merchant : t.description}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={80}
          />
        </label>
        <label>
          Expected back by
          <input
            className={bad('expectedOn')}
            type="date"
            value={by}
            onChange={(e) => setBy(e.target.value)}
            required
          />
        </label>
      </div>
      <p data-split-own>
        Your share: <b>{money(room - sum)}</b>
        {sum > room && <span className="error"> · that is {money(sum - room)} too much</span>}
      </p>
      {error && <p className="error">{error.text}</p>}
      <div className="row">
        <button className="primary">Save split</button>
        <button type="button" onClick={onBack}>
          Back
        </button>
      </div>
    </form>
  );
}

/** On Pay: what others still owe you, with a reminder text to send, and what came back lately. */
export function OwedCard() {
  const { data, reload } = useData<any>('/payment-requests');
  const [open, setOpen] = useState<string | null>(null);
  const [copied, setCopied] = useState('');
  if (!data || (!data.open.length && !data.settled.length)) return null;
  const patch = (id: string, body: object) =>
    api(`/payment-requests/${id}`, { method: 'PATCH', body }).then(() => {
      setOpen(null);
      reload();
    });
  const send = async (id: string, text: string) => {
    if (navigator.share) {
      try {
        await navigator.share({ text });
        return;
      } catch {
        /* cancelled: fall back to copying */
      }
    }
    await navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(id);
  };
  return (
    <section className="card owed" id="pay-owed" data-owed>
      <h2>Owed to you</h2>
      {data.open.length > 0 && (
        <p className="muted small">
          {money(data.totals.open)} from {data.totals.people} {data.totals.people === 1 ? 'person' : 'people'}
          {data.totals.late ? `, ${data.totals.late} late` : ''}. It shows in your outlook, but free to spend does not
          count on it until it arrives.
        </p>
      )}
      <ul className="payee-list">
        {data.open.map((s: any) => {
          const text = reminderText(s, data.me);
          return (
            <li key={s.id} data-owed-share={s.id}>
              <div className="row between">
                <div>
                  <b>{s.name}</b> · {money(s.amount)}
                  <div className="muted small">
                    {s.what} ·{' '}
                    {s.late ? (
                      <span className="status warn">
                        {s.late} {s.late === 1 ? 'day' : 'days'} late
                      </span>
                    ) : (
                      `by ${day(s.expectedOn)}`
                    )}
                  </div>
                </div>
                <button
                  className="link"
                  onClick={() => setOpen(open === s.id ? null : s.id)}
                  aria-expanded={open === s.id}
                >
                  {open === s.id ? 'Close' : 'Remind or settle'}
                </button>
              </div>
              {open === s.id && (
                <div className="owed-actions">
                  <p className="muted small">Send this yourself, in your chat app or by text message:</p>
                  <blockquote data-reminder-text>{text}</blockquote>
                  <RequestLink s={s} me={data.me} reload={reload} />
                  <div className="row">
                    <button className="primary" onClick={() => send(s.id, text)} data-remind>
                      {'share' in navigator ? 'Send reminder' : 'Copy reminder'}
                    </button>
                    {copied === s.id && <span className="muted small">Copied</span>}
                  </div>
                  {s.candidates.length > 0 && (
                    <>
                      <p className="muted small">Came in and could be theirs:</p>
                      {s.candidates.map((c: any) => (
                        <button
                          key={c.id}
                          className="chip"
                          onClick={() => patch(s.id, { status: 'paid', transactionId: c.id })}
                          data-owed-link
                        >
                          {money(c.amount)} on {day(c.date)} · {c.name}
                        </button>
                      ))}
                    </>
                  )}
                  <div className="row">
                    <button onClick={() => patch(s.id, { status: 'paid' })} data-owed-paid>
                      Paid another way
                    </button>
                    <button onClick={() => patch(s.id, { expectedOn: inDays(7) })}>A week more</button>
                    <button
                      className="link"
                      onClick={() =>
                        confirm(`Let ${s.name}'s ${money(s.amount)} go? It then counts as your own spending.`) &&
                        patch(s.id, { status: 'forgiven' })
                      }
                      data-owed-forgive
                    >
                      Let it go
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {data.settled.length > 0 && (
        <>
          <h3>Lately</h3>
          <ul className="payee-list settled">
            {data.settled.map((s: any) => (
              <li key={s.id} className="row between">
                <span>
                  {s.name} · {money(s.amount)}{' '}
                  <span className={`status ${s.status === 'paid' ? 'good' : 'warn'}`}>{STATUS[s.status]}</span>
                  <div className="muted small">
                    {s.what}
                    {s.settledOn ? ` · ${day(s.settledOn)}` : ''}
                  </div>
                </span>
                <button
                  className="link"
                  onClick={() => patch(s.id, { status: 'open' })}
                  title={s.settledTransactionId ? 'Not this payment: unlink it, it stays open' : 'Open again'}
                >
                  {s.settledTransactionId ? 'Not this payment' : 'Undo'}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

const ASKED_STATUS: Record<string, string> = { paid: 'paid', dismissed: 'not paying' };

/**
 * On Pay: requests others sent you as a link, that you added to your app. Pay fills in the payment;
 * your own outlook counts with it and your own nudges remind you. Mute someone to stop their requests.
 */
export function AskedCard() {
  const { data, reload } = useData<any>('/incoming-requests');
  if (!data || (!data.open.length && !data.done.length && !data.muted.length)) return null;
  const patch = (id: string, body: object) => api(`/incoming-requests/${id}`, { method: 'PATCH', body }).then(reload);
  const remove = (id: string) => api(`/incoming-requests/${id}`, { method: 'DELETE' }).then(reload);
  const mute = (r: any) =>
    confirm(`Mute ${r.fromName}? You get no reminders for their requests, and their links are not offered to add.`) &&
    api(`/incoming-requests/${r.id}/mute`, { method: 'POST' }).then(reload);
  const unmute = (id: string) => api(`/request-mutes/${id}`, { method: 'DELETE' }).then(reload);
  return (
    <section className="card owed asked" id="pay-asked" data-asked>
      <h2>Asked of you</h2>
      {data.open.length > 0 && (
        <p className="muted small">
          Requests you added from a link. Your outlook counts with them, and you get a reminder on the day.
        </p>
      )}
      <ul className="payee-list">
        {data.open.map((r: any) => (
          <li key={r.id} data-asked-request={r.id}>
            <div className="row between">
              <div>
                <b>{r.fromName}</b> · {money(r.amount)}
                <div className="muted small">
                  {r.what} ·{' '}
                  {r.late ? (
                    <span className="status warn">
                      due {r.late} {r.late === 1 ? 'day' : 'days'} ago
                    </span>
                  ) : (
                    `by ${day(r.dueOn)}`
                  )}
                </div>
                <div className="muted small">
                  {r.iban} · “{r.description}”
                </div>
              </div>
              <a
                className="button primary"
                href={payLink({
                  iban: r.iban.replace(/\s/g, ''),
                  name: r.fromName,
                  amount: r.amount,
                  desc: r.description,
                })}
                data-asked-pay
              >
                Pay
              </a>
            </div>
            <label className="count-switch asked-tell">
              <span className="small">Let {r.fromName} see it is in your app</span>
              <button
                className={`switch mini ${r.tellSender ? 'on' : ''}`}
                role="switch"
                aria-checked={r.tellSender}
                aria-label={`Let ${r.fromName} see it is in your app`}
                onClick={() => patch(r.id, { tellSender: !r.tellSender })}
                data-asked-tell
              >
                <i />
              </button>
            </label>
            <div className="row">
              <button onClick={() => patch(r.id, { status: 'paid' })} data-asked-paid>
                Paid another way
              </button>
              <button
                className="link"
                onClick={() =>
                  confirm(`Not paying ${r.fromName}'s request? It leaves your outlook and gives no more reminders.`) &&
                  patch(r.id, { status: 'dismissed' })
                }
                data-asked-dismiss
              >
                Not paying it
              </button>
              {!r.muted && (
                <button className="link" onClick={() => mute(r)} data-asked-mute>
                  Mute {r.fromName}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {data.done.length > 0 && (
        <>
          <h3>Lately</h3>
          <ul className="payee-list settled">
            {data.done.map((r: any) => (
              <li key={r.id} className="row between" data-asked-done={r.id}>
                <span>
                  {r.fromName} · {money(r.amount)}{' '}
                  <span className={`status ${r.status === 'paid' || r.closed ? 'good' : 'warn'}`}>
                    {r.closed ?? ASKED_STATUS[r.status]}
                  </span>
                  <div className="muted small">
                    {r.what}
                    {r.paidOn ? ` · ${day(r.paidOn)}` : ''}
                  </div>
                </span>
                <span className="row">
                  {!r.closed && (
                    <button className="link" onClick={() => patch(r.id, { status: 'open' })}>
                      Open again
                    </button>
                  )}
                  <button className="link" onClick={() => remove(r.id)} data-asked-remove>
                    Remove
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {data.muted.length > 0 && (
        <p className="muted small" data-asked-muted>
          Muted:{' '}
          {data.muted.map((m: any, i: number) => (
            <span key={m.id}>
              {i ? ', ' : ''}
              {m.name}{' '}
              <button className="link" onClick={() => unmute(m.id)}>
                unmute
              </button>
            </span>
          ))}
        </p>
      )}
    </section>
  );
}
