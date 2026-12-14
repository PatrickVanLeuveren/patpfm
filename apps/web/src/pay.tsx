import { useEffect, useMemo, useState } from 'react';
import { addDaysTo, api, day, dayLong, dayOf, money, todayIs } from './api';
import { useData } from './usedata';
import { sampleIban } from './iban';
import { AskedCard, OwedCard } from './split';

const iban4 = (s: string) =>
  s
    .replace(/\s+/g, '')
    .toUpperCase()
    .replace(/(.{4})(?=.)/g, '$1 ');
const euros = (s: string) => Math.round(Number(s.replace(/\s/g, '').replace(',', '.')) * 100);
const initials = (name: string) =>
  name
    .replace(/[^\p{L}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || '€';
const when = (s: string) =>
  new Date(s).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const PURPOSE: Record<string, [string, string]> = {
  payment: ['💸', 'Payment'],
  own_transfer: ['🔁', 'Between your accounts'],
  pay_yourself_first: ['🎯', 'To your goals'],
  bill_cover: ['🛟', 'Bill cover'],
};
const STATUS: Record<string, [string, string]> = {
  requested: ['Asked', 'wait'],
  accepted: ['Bank accepted', 'wait'],
  executed: ['Done', 'good'],
  rejected: ['Refused', 'bad'],
  failed: ['Failed', 'bad'],
  expired: ['No answer', 'bad'],
};
const CHECK: Record<string, [string, string, string]> = {
  match: ['✓', 'good', 'The name matches this account'],
  close_match: ['≈', 'warn', 'The name is close to the name the bank has'],
  no_match: ['✕', 'bad', 'The name does not match this account'],
  not_possible: ['?', 'muted', 'The name could not be checked'],
};

const localDay = (d = new Date()) => dayOf(d);
const plusDays = (n: number) => addDaysTo(todayIs(), n);
const CADENCE: Record<string, string> = {
  weekly: 'Every week',
  four_weekly: 'Every 4 weeks',
  monthly: 'Every month',
  quarterly: 'Every quarter',
  half_yearly: 'Every half year',
  yearly: 'Every year',
};
/** "Once on 18 Dec" or "Every month from 13 Dec until 13 Mar". */
const whenText = (
  w: { start?: string; nextDate?: string; cadence: string | null; end?: string | null; endDate?: string | null },
  from = 'from',
) => {
  const first = w.start ?? w.nextDate!,
    end = w.end ?? w.endDate;
  return w.cadence
    ? `${CADENCE[w.cadence] ?? w.cadence} ${from} ${day(first)}${end ? ` until ${day(end)}` : ''}`
    : `Once on ${dayLong(first)}`;
};
type When =
  { kind: 'now' } | { kind: 'later'; start: string } | { kind: 'repeat'; start: string; cadence: string; end: string };

type To =
  { kind: 'own'; accountId: string } | { kind: 'payee'; payeeId: string } | { kind: 'new'; name: string; iban: string };

/** The badge for the outcome of the name check. */
function NameBadge({ result, holder }: { result: string; holder?: string | null }) {
  const [icon, tone, text] = CHECK[result] ?? CHECK.not_possible;
  return (
    <span className={`name-badge ${tone}`} title={holder ? `${text}: ${holder}` : text}>
      <i aria-hidden="true">{icon}</i>
      {text}
    </span>
  );
}

/** A balance before and after, as a bar: what stays and what goes or comes. */
function BalanceBar({ label, before, after }: { label: string; before: number; after: number }) {
  const top = Math.max(before, after, 1),
    lo = Math.min(0, after);
  const pct = (v: number) => `${Math.max(0, Math.min(100, ((v - lo) / (top - lo)) * 100))}%`;
  const out = after < before;
  return (
    <div className="bal" role="img" aria-label={`${label}: ${money(before)} now, ${money(after)} after`}>
      <div className="row between small">
        <span className="muted">{label}</span>
        <span>
          <span className="muted">{money(before)} → </span>
          <b className={after < 0 ? 'neg' : ''}>{money(after)}</b>
        </span>
      </div>
      <div className="bal-track">
        <i
          className="keep"
          style={{
            left: pct(Math.max(0, lo)),
            width: `calc(${pct(Math.min(before, after))} - ${pct(Math.max(0, lo))})`,
          }}
        />
        <i
          className={out ? 'out' : 'in'}
          style={{
            left: pct(Math.min(before, after)),
            width: `calc(${pct(Math.max(before, after))} - ${pct(Math.min(before, after))})`,
          }}
        />
        {lo < 0 && <u style={{ left: pct(0) }} />}
      </div>
    </div>
  );
}

/** The form: from, to, amount, description. */
function Order({ data, initial, onCheck }: { data: any; initial: any; onCheck: (order: any, view: any) => void }) {
  const from0 = data.accounts.find((a: any) => a.canPayOthers) ?? data.accounts.find((a: any) => a.canPayFrom);
  const [fromId, setFromId] = useState<string>(initial?.fromId ?? from0?.id ?? '');
  const [to, setTo] = useState<To>(
    initial?.to ??
      (data.payees.length ? { kind: 'payee', payeeId: data.payees[0].id } : { kind: 'new', name: '', iban: '' }),
  );
  const [amount, setAmount] = useState<string>(initial?.amountText ?? '');
  const [description, setDescription] = useState<string>(initial?.description ?? '');
  const [when, setWhen] = useState<When>(initial?.when ?? { kind: 'now' });
  const [ibanNote, setIbanNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<{ error: string; field?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const from = data.accounts.find((a: any) => a.id === fromId);
  const own = data.accounts.filter((a: any) => a.id !== fromId);
  const mode = to.kind === 'own' ? 'own' : 'other';
  const toOthers = from?.canPayOthers !== false;
  // A savings account only pays out to your own accounts.
  useEffect(() => {
    if (from && !from.canPayOthers && mode === 'other' && own[0])
      setTo({ kind: 'own', accountId: own.find((a: any) => a.canPayOthers)?.id ?? own[0].id });
  }, [fromId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (to.kind === 'own' && to.accountId === fromId && own[0]) setTo({ kind: 'own', accountId: own[0].id });
  }, [fromId]); // eslint-disable-line react-hooks/exhaustive-deps
  const checkIban = () => {
    if (to.kind !== 'new' || !to.iban.trim()) return setIbanNote(null);
    api('/payees/check', { method: 'POST', body: { name: to.name || '?', iban: to.iban } })
      .then((r: any) => {
        setTo({ ...to, iban: r.formatted });
        setIbanNote({ ok: true, text: 'Account number is valid' });
      })
      .catch((e) => setIbanNote({ ok: false, text: e.message }));
  };
  const order = () => ({
    fromId,
    amount: euros(amount || '0'),
    description,
    ...(to.kind === 'own'
      ? { toAccountId: to.accountId }
      : to.kind === 'payee'
        ? { payeeId: to.payeeId }
        : { name: to.name, iban: to.iban }),
    ...(when.kind === 'later'
      ? { schedule: { start: when.start, cadence: null } }
      : when.kind === 'repeat'
        ? { schedule: { start: when.start, cadence: when.cadence, end: when.end || null } }
        : {}),
  });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const o = order();
    if (!amount.trim() || Number.isNaN(o.amount))
      return setError({ error: 'Fill in an amount, for example 25 or 12,50', field: 'amount' });
    setBusy(true);
    setError(null);
    api('/payments/check', { method: 'POST', body: o })
      .then((view) => onCheck({ ...o, to, when, amountText: amount }, view))
      .catch((err) => setError({ error: err.message, field: (err as any).field }))
      .finally(() => setBusy(false));
  };
  const bad = (f: string) => (error?.field === f ? 'invalid' : '');
  return (
    <form className="pay-form" onSubmit={submit} data-pay-form>
      <fieldset>
        <legend>From</legend>
        <div className="acc-pick" role="radiogroup" aria-label="Pay from">
          {data.accounts
            .filter((a: any) => a.canPayFrom)
            .map((a: any) => (
              <button
                type="button"
                key={a.id}
                role="radio"
                aria-checked={a.id === fromId}
                className={`acc ${a.id === fromId ? 'on' : ''} ${bad('from')}`}
                onClick={() => setFromId(a.id)}
              >
                <b>{a.name}</b>
                <span className="num">{money(a.balance)}</span>
                <small className="muted">
                  {a.type === 'savings' ? 'savings · to your own accounts' : iban4(a.ref)}
                </small>
              </button>
            ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>To</legend>
        <div className="seg" role="tablist" aria-label="Who you pay">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'other'}
            className={mode === 'other' ? 'on' : ''}
            disabled={!toOthers}
            title={toOthers ? '' : 'A savings account only pays out to your own accounts'}
            onClick={() =>
              setTo(
                data.payees.length
                  ? { kind: 'payee', payeeId: data.payees[0].id }
                  : { kind: 'new', name: '', iban: '' },
              )
            }
          >
            Someone else
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'own'}
            className={mode === 'own' ? 'on' : ''}
            onClick={() =>
              own[0] &&
              setTo({ kind: 'own', accountId: own.find((a: any) => a.type !== 'credit_card')?.id ?? own[0].id })
            }
          >
            My own account
          </button>
        </div>
        {mode === 'own' ? (
          <div className="acc-pick" role="radiogroup" aria-label="Transfer to">
            {own.map((a: any) => (
              <button
                type="button"
                key={a.id}
                role="radio"
                aria-checked={to.kind === 'own' && to.accountId === a.id}
                className={`acc ${to.kind === 'own' && to.accountId === a.id ? 'on' : ''}`}
                onClick={() => setTo({ kind: 'own', accountId: a.id })}
              >
                <b>{a.name}</b>
                <span className="num">{money(a.balance)}</span>
                <small className="muted">{a.type === 'credit_card' ? 'pay off the card' : iban4(a.ref)}</small>
              </button>
            ))}
          </div>
        ) : (
          <>
            <div className="payee-pick" role="radiogroup" aria-label="Pay to">
              {data.payees.map((p: any) => (
                <button
                  type="button"
                  key={p.id}
                  role="radio"
                  aria-checked={to.kind === 'payee' && to.payeeId === p.id}
                  className={`payee-chip ${to.kind === 'payee' && to.payeeId === p.id ? 'on' : ''}`}
                  onClick={() => setTo({ kind: 'payee', payeeId: p.id })}
                >
                  <span className="ava" aria-hidden="true">
                    {initials(p.name)}
                  </span>
                  <span>
                    <b>{p.name}</b>
                    <small className="muted">{iban4(p.iban)}</small>
                  </span>
                </button>
              ))}
              <button
                type="button"
                role="radio"
                aria-checked={to.kind === 'new'}
                className={`payee-chip new ${to.kind === 'new' ? 'on' : ''}`}
                onClick={() => setTo({ kind: 'new', name: '', iban: '' })}
              >
                <span className="ava" aria-hidden="true">
                  +
                </span>
                <span>
                  <b>Someone new</b>
                  <small className="muted">name and account number</small>
                </span>
              </button>
            </div>
            {to.kind === 'new' && (
              <div className="new-payee">
                <label>
                  Name
                  <input
                    className={bad('name')}
                    autoComplete="off"
                    maxLength={70}
                    value={to.name}
                    onChange={(e) => setTo({ ...to, name: e.target.value })}
                    placeholder="As the account is in"
                  />
                </label>
                <label>
                  Account number (IBAN)
                  <input
                    className={`mono ${bad('iban')}`}
                    autoComplete="off"
                    inputMode="text"
                    autoCapitalize="characters"
                    value={to.iban}
                    onChange={(e) => {
                      setTo({ ...to, iban: e.target.value });
                      setIbanNote(null);
                    }}
                    onBlur={checkIban}
                    placeholder="NL00 BANK 0123 4567 89"
                  />
                </label>
                <p className="small muted sample-iban">
                  No account number at hand?{' '}
                  <button
                    type="button"
                    className="link"
                    data-sample-iban
                    onClick={() => {
                      setTo({ ...to, name: to.name || 'Sam Example', iban: sampleIban() });
                      setIbanNote({
                        ok: true,
                        text: 'A made-up account number (bank code DEMO): valid, but no real bank has it',
                      });
                    }}
                  >
                    Make up an example IBAN
                  </button>
                </p>
                {ibanNote && (
                  <p className={`small ${ibanNote.ok ? 'pos' : 'error'}`} role="status">
                    {ibanNote.ok ? '✓ ' : ''}
                    {ibanNote.text}
                  </p>
                )}
                {data.examples.length > 0 && (
                  <p className="small muted examples">
                    Example data: type a name a little differently to see the name check at work. Try{' '}
                    {data.examples.map((x: any, i: number) => (
                      <span key={x.iban}>
                        {i ? (i === data.examples.length - 1 ? ' or ' : ', ') : ''}
                        <button
                          type="button"
                          className="link"
                          onClick={() => {
                            setTo({ kind: 'new', name: x.holder, iban: iban4(x.iban) });
                            setIbanNote({ ok: true, text: 'Account number is valid' });
                          }}
                        >
                          {x.holder}
                        </button>
                      </span>
                    ))}
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </fieldset>
      <div className="row form-row pay-amount">
        <label>
          Amount
          <span className="unit-input big">
            <span>€</span>
            <input
              className={bad('amount')}
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0,00"
              aria-label="Amount in euros"
            />
          </span>
        </label>
        <label className="grow">
          Description <span className="muted small">(optional, {140 - description.length} left)</span>
          <input
            className={bad('description')}
            maxLength={140}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What it is for"
          />
        </label>
      </div>
      <fieldset className="pay-when">
        <legend>When</legend>
        <div className="seg" role="tablist" aria-label="When to pay">
          {(
            [
              ['now', 'Now'],
              ['later', 'Later'],
              ['repeat', 'Repeat'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={when.kind === k}
              className={when.kind === k ? 'on' : ''}
              onClick={() =>
                setWhen(
                  k === 'now'
                    ? { kind: 'now' }
                    : k === 'later'
                      ? {
                          kind: 'later',
                          start: when.kind !== 'now' && when.start > localDay() ? when.start : plusDays(1),
                        }
                      : {
                          kind: 'repeat',
                          start: when.kind !== 'now' ? when.start : localDay(),
                          cadence: 'monthly',
                          end: '',
                        },
                )
              }
            >
              {label}
            </button>
          ))}
        </div>
        {when.kind === 'later' && (
          <div className="row form-row when-row">
            <label>
              On
              <input
                type="date"
                className={bad('when')}
                min={plusDays(1)}
                max={plusDays(366)}
                value={when.start}
                onChange={(e) => setWhen({ ...when, start: e.target.value })}
              />
            </label>
            <p className="muted small grow">
              Your bank is asked on that day. Until then it counts in Coming up and in free to spend.
            </p>
          </div>
        )}
        {when.kind === 'repeat' && (
          <div className="row form-row when-row">
            <label>
              How often
              <select value={when.cadence} onChange={(e) => setWhen({ ...when, cadence: e.target.value })}>
                {(data.cadences ?? Object.keys(CADENCE)).map((c: string) => (
                  <option key={c} value={c}>
                    {CADENCE[c] ?? c}
                  </option>
                ))}
              </select>
            </label>
            <label>
              First on
              <input
                type="date"
                className={bad('when')}
                min={localDay()}
                max={plusDays(366)}
                value={when.start}
                onChange={(e) => setWhen({ ...when, start: e.target.value })}
              />
            </label>
            <label>
              Until <span className="muted small">(optional)</span>
              <input
                type="date"
                min={when.start}
                value={when.end}
                onChange={(e) => setWhen({ ...when, end: e.target.value })}
              />
            </label>
          </div>
        )}
      </fieldset>
      {error && (
        <p className="error" role="alert">
          {error.error}
        </p>
      )}
      <div className="row end">
        <button className="primary" disabled={busy || !from}>
          {busy ? 'Checking…' : 'Check'}
        </button>
      </div>
    </form>
  );
}

/** What will happen: who gets what, the name check, balances and free to spend after. Confirm here. */
function Review({
  order,
  view,
  onBack,
  onSent,
  onScheduled,
}: {
  order: any;
  view: any;
  onBack: () => void;
  onSent: (id: string) => void;
  onScheduled: (k: any) => void;
}) {
  const [key] = useState(() => crypto.randomUUID());
  const [password, setPassword] = useState('');
  const [accept, setAccept] = useState(false);
  const [save, setSave] = useState(true);
  const [name, setName] = useState(order.name as string | undefined);
  const [error, setError] = useState<{ error: string; field?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const nc = view.nameCheck;
  const other = view.to.kind === 'other';
  const mustAccept = nc && (nc.result === 'no_match' || nc.result === 'close_match') && name === order.name;
  const send = (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    api('/payments', {
      method: 'POST',
      body: {
        ...order,
        to: undefined,
        when: undefined,
        amountText: undefined,
        ...(name !== order.name ? { name } : {}),
        key,
        password: other ? password : undefined,
        acceptName: accept,
        savePayee: other && order.name !== undefined ? save : undefined,
      },
    })
      .then((r: any) => (r.scheduled ? onScheduled(r.scheduled) : onSent(r.id)))
      .catch((err) => setError({ error: err.message, field: (err as any).field }))
      .finally(() => setBusy(false));
  };
  return (
    <form className="pay-review" onSubmit={send} data-pay-review>
      <div
        className="flow"
        aria-label={`${money(view.amount)} from ${view.from.name} to ${other ? name : view.to.name}`}
      >
        <div className="flow-end">
          <span className="ava" aria-hidden="true">
            {initials(view.from.name)}
          </span>
          <b>{view.from.name}</b>
          <small className="muted mono">{iban4(view.from.ref)}</small>
        </div>
        <div className="flow-arrow">
          <b className="num">{money(view.amount)}</b>
          <i aria-hidden="true" />
          <small className="muted">{view.description || 'no description'}</small>
        </div>
        <div className="flow-end">
          <span className={`ava ${other ? 'other' : ''}`} aria-hidden="true">
            {initials(other ? (name ?? '') : view.to.name)}
          </span>
          <b>{other ? name : view.to.name}</b>
          <small className="muted mono">{iban4(other ? view.to.iban : view.to.ref)}</small>
        </div>
      </div>
      {nc && (
        <div className={`name-check ${CHECK[nc.result]?.[1]}`} data-name-check={nc.result}>
          <NameBadge result={nc.result} holder={nc.holder} />
          {nc.result === 'close_match' && name === order.name && (
            <p className="small">
              The bank knows this account as <b>{nc.holder}</b>.{' '}
              <button
                type="button"
                className="link"
                onClick={() => {
                  setName(nc.holder);
                  setAccept(true);
                }}
              >
                Use that name
              </button>
            </p>
          )}
          {nc.result === 'close_match' && name !== order.name && (
            <p className="small">Using the name the bank has: {name}.</p>
          )}
          {nc.result === 'no_match' && (
            <p className="small">
              Check the name and the account number with the person you pay. Money sent to the wrong account is hard to
              get back.
            </p>
          )}
          {nc.result === 'not_possible' && (
            <p className="small">
              The bank of this account could not check the name. Make sure the account number is right.
            </p>
          )}
          {mustAccept && (
            <label className="check-row small">
              <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} /> I checked it and
              want to pay anyway
            </label>
          )}
        </div>
      )}
      {view.when && (
        <div className="when-box" data-when>
          <b>🗓️ {whenText(view.when)}</b>
          {view.when.cadence && (
            <div className="muted small">
              Next dates: {view.when.nextDates.map((d: string) => day(d)).join(', ')}
              {view.when.nextDates.length === 3 ? ', …' : ''}
            </div>
          )}
          <div className="muted small">
            {view.when.timesThisPeriod
              ? `${view.when.timesThisPeriod === 1 ? 'Once' : `${view.when.timesThisPeriod} times`} before your next payday, so free to spend counts it from now.`
              : 'After your next payday, so free to spend this month stays as it is.'}{' '}
            Your bank is asked on each date; you can pause, change or cancel it until then.
          </div>
        </div>
      )}
      <div className="bals">
        {!view.when && <BalanceBar label={view.from.name} before={view.from.balance} after={view.from.balanceAfter} />}
        {!view.when && view.to.kind === 'own' && (
          <BalanceBar label={view.to.name} before={view.to.balance} after={view.to.balanceAfter} />
        )}
        {view.freeToSpend && view.freeToSpend.after !== view.freeToSpend.now && (
          <BalanceBar label="Free to spend until payday" before={view.freeToSpend.now} after={view.freeToSpend.after} />
        )}
      </div>
      {view.warnings.map((w: string) => (
        <p key={w} className="notice-line small" role="note">
          ⚠️ {w}
        </p>
      ))}
      {other && order.name !== undefined && (
        <label className="check-row small">
          <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} /> Save {name} as a payee
        </label>
      )}
      {other && (
        <label className="confirm-pw">
          Confirm with your password
          <input
            type="password"
            autoComplete="current-password"
            className={error?.field === 'password' ? 'invalid' : ''}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <span className="muted small">
            Your bank asks for this, or for your fingerprint, before money goes to someone else. Here it is your sign-in
            password.
          </span>
        </label>
      )}
      {error && (
        <p className="error" role="alert">
          {error.error}
        </p>
      )}
      <div className="row end wrap">
        <button type="button" onClick={onBack}>
          Change
        </button>
        <button className="primary" disabled={busy || (other && !password) || (mustAccept && !accept)}>
          {busy ? 'Sending…' : `${view.when ? 'Schedule' : 'Send'} ${money(view.amount)}`}
        </button>
      </div>
    </form>
  );
}

/** After sending: the request at the bank, step by step, until the outcome is in. */
function Sent({ t, onNew }: { t: any; onNew: () => void }) {
  if (!t) return <p className="muted">Sending…</p>;
  const busy = t.status === 'requested' || t.status === 'accepted';
  const failed = ['rejected', 'failed', 'expired'].includes(t.status);
  return (
    <div className="pay-sent" data-pay-sent={t.status} role="status" aria-live="polite">
      <div className={`sent-mark ${failed ? 'bad' : busy ? 'busy' : 'good'}`} aria-hidden="true">
        {failed ? '!' : busy ? '…' : '✓'}
      </div>
      <h3>
        {failed
          ? 'Not sent'
          : busy
            ? `Sending ${money(t.amount)} to ${t.toAccount}`
            : `${money(t.amount)} sent to ${t.toAccount}`}
      </h3>
      <ol className="steps" aria-label="Progress of your transfer">
        <li className="done">Asked</li>
        <li className={t.status === 'requested' ? 'now' : failed && t.status !== 'rejected' ? '' : 'done'}>
          Bank accepted
        </li>
        <li className={t.status === 'accepted' ? 'now' : t.status === 'executed' ? 'done' : ''}>Money moved</li>
      </ol>
      <p className="muted small">
        {failed
          ? `${t.reason ?? 'The bank did not carry it out.'} Nothing was moved.`
          : busy
            ? 'Your bank is carrying it out. You can leave this page: the outcome comes in by itself, and as a nudge if it fails.'
            : `From ${t.fromAccount}${t.bankReference ? ` · bank reference ${t.bankReference}` : ''}. Your balance and free to spend follow.`}
      </p>
      {!busy && (
        <div className="row end">
          <button className="primary" onClick={onNew}>
            New transfer
          </button>
        </div>
      )}
    </div>
  );
}

/** Your payees: pay, rename, remove, add. */
function Payees({ data, reload, onPay }: { data: any; reload: () => void; onPay: (payeeId: string) => void }) {
  const [edit, setEdit] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ name: string; iban: string } | null>(null);
  const [error, setError] = useState('');
  const run = (p: Promise<unknown>) =>
    p
      .then(() => {
        setError('');
        setEdit(null);
        setAdding(null);
        reload();
      })
      .catch((e) => setError(e.message));
  return (
    <section className="card" data-payees>
      <div className="row between">
        <h2>Payees</h2>
        {!adding && (
          <button className="small" onClick={() => setAdding({ name: '', iban: '' })}>
            + Add
          </button>
        )}
      </div>
      {adding && (
        <form
          className="row form-row"
          onSubmit={(e) => {
            e.preventDefault();
            run(api('/payees', { method: 'POST', body: adding }));
          }}
        >
          <input
            placeholder="Name"
            maxLength={70}
            value={adding.name}
            onChange={(e) => setAdding({ ...adding, name: e.target.value })}
          />
          <input
            className="mono"
            placeholder="IBAN"
            value={adding.iban}
            onChange={(e) => setAdding({ ...adding, iban: e.target.value })}
          />
          <button
            type="button"
            className="link small"
            data-sample-iban
            title="A made-up but valid account number (bank code DEMO)"
            onClick={() => setAdding({ ...adding, name: adding.name || 'Sam Example', iban: sampleIban() })}
          >
            Example IBAN
          </button>
          <button className="primary" disabled={!adding.name.trim() || !adding.iban.trim()}>
            Add
          </button>
          <button type="button" onClick={() => setAdding(null)}>
            Cancel
          </button>
        </form>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!data.payees.length ? (
        <p className="muted">
          People and companies you pay show up here. Tick "Save as a payee" when you pay someone new, or add one here.
        </p>
      ) : (
        <ul className="payee-list">
          {data.payees.map((p: any) => (
            <li key={p.id} data-payee={p.id}>
              <span className="ava" aria-hidden="true">
                {initials(p.name)}
              </span>
              <div className="grow">
                {edit === p.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      run(
                        api(`/payees/${p.id}`, {
                          method: 'PATCH',
                          body: { name: (e.currentTarget.elements.namedItem('n') as HTMLInputElement).value },
                        }),
                      );
                    }}
                  >
                    <input
                      name="n"
                      autoFocus
                      defaultValue={p.name}
                      maxLength={70}
                      aria-label="Name"
                      onKeyDown={(e) => e.key === 'Escape' && setEdit(null)}
                    />
                  </form>
                ) : (
                  <b>{p.name}</b>
                )}
                <div className="muted small mono">{iban4(p.iban)}</div>
                <div className="small">
                  {p.nameCheck && <NameBadge result={p.nameCheck} holder={p.holderName} />}
                  {p.lastPaidAt && <span className="muted"> · last paid {when(p.lastPaidAt)}</span>}
                </div>
              </div>
              <div className="payee-actions">
                <button className="small primary" onClick={() => onPay(p.id)}>
                  Pay
                </button>
                <button className="link small" onClick={() => setEdit(edit === p.id ? null : p.id)}>
                  {edit === p.id ? 'Cancel' : 'Rename'}
                </button>
                <button
                  className="link small"
                  onClick={() =>
                    confirm(`Remove ${p.name} from your payees? Payments made to them stay.`) &&
                    run(api(`/payees/${p.id}`, { method: 'DELETE' }))
                  }
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** After scheduling: what was planned and when the bank is asked. */
function Planned({ k, onNew }: { k: any; onNew: () => void }) {
  return (
    <div className="pay-sent" data-pay-planned role="status" aria-live="polite">
      <div className="sent-mark good" aria-hidden="true">
        🗓️
      </div>
      <h3>
        {money(k.amount)} to {k.toName} is scheduled
      </h3>
      <p>
        <b>{whenText(k, 'from')}</b>
      </p>
      <p className="muted small">
        {k.lastRequest
          ? 'The first one is on its way now; you see it under Sent lately. '
          : `Next: ${dayLong(k.nextDate)}. `}
        It counts in Coming up, the outlook and free to spend. You find it under Scheduled, where you can pause, change
        or cancel it.
      </p>
      <div className="row end">
        <button className="primary" onClick={onNew}>
          New transfer
        </button>
      </div>
    </div>
  );
}

/** One scheduled payment, with pause, change and cancel for the ones you made here. */
function ScheduledRow({ k, reload }: { k: any; reload: () => void }) {
  const [edit, setEdit] = useState<{ amount: string; nextDate: string; endDate: string; password: string } | null>(
    null,
  );
  const [error, setError] = useState<{ error: string; field?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = (p: Promise<unknown>) => {
    setBusy(true);
    p.then(() => {
      setError(null);
      setEdit(null);
      reload();
    })
      .catch((e) => setError({ error: e.message, field: e.field }))
      .finally(() => setBusy(false));
  };
  const failed = k.lastRequest && ['rejected', 'failed', 'expired'].includes(k.lastRequest.status);
  const amountChanged = edit && euros(edit.amount || '0') !== k.amount;
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!edit) return;
    const body: any = { nextDate: edit.nextDate, endDate: k.cadence ? edit.endDate || null : undefined };
    if (amountChanged) {
      body.amount = euros(edit.amount);
      if (k.toSomeoneElse) body.password = edit.password;
    }
    run(api(`/scheduled/${k.id}`, { method: 'PATCH', body }));
  };
  return (
    <li data-scheduled={k.id} className={k.paused ? 'paused' : ''}>
      <span className="ava" aria-hidden="true">
        {k.toSomeoneElse ? initials(k.toName) : '🔁'}
      </span>
      <div className="grow">
        <b>{k.toName}</b>
        {k.origin === 'bank' && (
          <span
            className="status-chip"
            title="Your bank told us about this payment order. Change or cancel it at your bank."
          >
            at your bank
          </span>
        )}
        {k.paused && <span className="status-chip wait">paused</span>}
        <div className="muted small">
          {k.cadence ? CADENCE[k.cadence] : 'Once'} · {k.paused ? 'paused, next would be' : 'next'}{' '}
          {dayLong(k.nextDate)}
          {k.endDate ? ` · until ${day(k.endDate)}` : ''} · from {k.fromAccount}
          {k.description ? ` · ${k.description}` : ''}
        </div>
        {failed && (
          <div className="small neg">
            {day(k.lastRequest.dueOn)}: {(k.lastRequest.reason ?? 'not carried out').replace(/\.$/, '')}. That date was
            skipped.
          </div>
        )}
        {edit && (
          <form className="sched-edit" onSubmit={save}>
            <label>
              Amount
              <span className="unit-input">
                <span>€</span>
                <input
                  className={error?.field === 'amount' ? 'invalid' : ''}
                  inputMode="decimal"
                  value={edit.amount}
                  onChange={(e) => setEdit({ ...edit, amount: e.target.value })}
                />
              </span>
            </label>
            <label>
              Next on
              <input
                type="date"
                className={error?.field === 'nextDate' ? 'invalid' : ''}
                min={localDay()}
                value={edit.nextDate}
                onChange={(e) => setEdit({ ...edit, nextDate: e.target.value })}
              />
            </label>
            {k.cadence && (
              <label>
                Until
                <input
                  type="date"
                  min={edit.nextDate}
                  value={edit.endDate}
                  onChange={(e) => setEdit({ ...edit, endDate: e.target.value })}
                />
              </label>
            )}
            {amountChanged && k.toSomeoneElse && (
              <label>
                Password
                <input
                  type="password"
                  autoComplete="current-password"
                  className={error?.field === 'password' ? 'invalid' : ''}
                  value={edit.password}
                  onChange={(e) => setEdit({ ...edit, password: e.target.value })}
                />
              </label>
            )}
            <div className="row">
              <button className="primary small" disabled={busy}>
                Save
              </button>
              <button
                type="button"
                className="small"
                onClick={() => {
                  setEdit(null);
                  setError(null);
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
        {error && (
          <p className="error small" role="alert">
            {error.error}
          </p>
        )}
      </div>
      <div className="payee-actions">
        <b className="num">{money(k.amount)}</b>
        {k.origin === 'app' && !edit && (
          <>
            <button
              className="link small"
              disabled={busy}
              onClick={() => run(api(`/scheduled/${k.id}`, { method: 'PATCH', body: { paused: !k.paused } }))}
            >
              {k.paused ? 'Resume' : 'Pause'}
            </button>
            <button
              className="link small"
              onClick={() =>
                setEdit({
                  amount: (k.amount / 100).toFixed(2).replace('.', ','),
                  nextDate: k.nextDate,
                  endDate: k.endDate ?? '',
                  password: '',
                })
              }
            >
              Change
            </button>
            <button
              className="link small"
              disabled={busy}
              onClick={() =>
                confirm(
                  `Cancel ${k.cadence ? 'all future payments' : 'the payment'} of ${money(k.amount)} to ${k.toName}?`,
                ) && run(api(`/scheduled/${k.id}`, { method: 'DELETE' }))
              }
            >
              Cancel
            </button>
          </>
        )}
      </div>
    </li>
  );
}

/** Payments planned for later: yours, and the payment orders your bank told about. */
function Scheduled({ data, reload }: { data: any; reload: () => void }) {
  const list = data.scheduled ?? [];
  const perMonth = list
    .filter((k: any) => !k.paused && k.cadence)
    .reduce(
      (sum: number, k: any) =>
        sum +
        (k.amount *
          (
            { weekly: 52, four_weekly: 13, monthly: 12, quarterly: 4, half_yearly: 2, yearly: 1 } as Record<
              string,
              number
            >
          )[k.cadence]) /
          12,
      0,
    );
  return (
    <section className="card" id="pay-scheduled" data-scheduled-list>
      <div className="row between">
        <h2>Scheduled</h2>
        {perMonth > 0 && <span className="muted small">about {money(Math.round(perMonth))} a month</span>}
      </div>
      {!list.length ? (
        <p className="muted">
          Nothing planned. Choose <b>Later</b> or <b>Repeat</b> under <i>When</i> to pay on a later date or every month.
        </p>
      ) : (
        <ul className="payee-list">
          {list.map((k: any) => (
            <ScheduledRow key={k.id} k={k} reload={reload} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** What was sent lately, with the status at the bank. */
function Recent({ transfers }: { transfers: any[] }) {
  if (!transfers.length) return <p className="muted">Nothing sent yet.</p>;
  return (
    <ul className="transfer-list">
      {transfers.slice(0, 12).map((t) => {
        const [icon, kind] = PURPOSE[t.purpose] ?? ['💶', t.purpose];
        const [label, tone] = STATUS[t.status] ?? [t.status, 'muted'];
        return (
          <li key={t.id} data-transfer={t.status}>
            <span className="ava" aria-hidden="true">
              {icon}
            </span>
            <div className="grow">
              <b>{t.toAccount}</b>
              {t.scheduledId && (
                <span className="status-chip" title={`Scheduled for ${t.dueOn}`}>
                  scheduled
                </span>
              )}
              <div className="muted small">
                {kind} · from {t.fromAccount} · {when(t.requestedAt)}
                {t.description ? ` · ${t.description}` : ''}
              </div>
              {['rejected', 'failed', 'expired'].includes(t.status) && t.reason && (
                <div className="small neg">{t.reason}</div>
              )}
            </div>
            <div className="right">
              <b className="num">{money(t.amount)}</b>
              <div>
                <span className={`status-chip ${tone}`}>{label}</span>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function fromLink(data: any) {
  const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
  if (![...q.keys()].length) return undefined;
  const iban = (q.get('iban') ?? '').replace(/\s+/g, '').toUpperCase();
  const payee = iban && data.payees.find((p: any) => p.iban === iban);
  const own = iban && data.accounts.find((a: any) => a.ref.replace(/\s+/g, '').toUpperCase() === iban);
  const amount = Number(q.get('amount'));
  return {
    fromId: data.accounts.some((a: any) => a.id === q.get('from') && a.canPayFrom) ? q.get('from') : undefined,
    to: own
      ? { kind: 'own', accountId: own.id }
      : payee
        ? { kind: 'payee', payeeId: payee.id }
        : iban
          ? { kind: 'new', name: q.get('name') ?? '', iban: iban4(iban) }
          : undefined,
    amountText: amount > 0 ? (amount / 100).toFixed(2).replace('.', ',') : undefined,
    description: q.get('desc')?.slice(0, 140) ?? undefined,
  };
}

export function Pay() {
  const { data, error, reload } = useData<any>('/payments');
  const [step, setStep] = useState<
    | { at: 'order'; initial?: any }
    | { at: 'review'; order: any; view: any }
    | { at: 'sent'; id: string }
    | { at: 'planned'; k: any }
  >({ at: 'order' });
  const [formKey, setFormKey] = useState(0);
  const [linked, setLinked] = useState(false);
  // Filled in from a link once, when the data is in; the address bar is then cleaned up.
  useEffect(() => {
    if (!data || linked) return;
    setLinked(true);
    const initial = fromLink(data);
    if (initial) {
      setStep({ at: 'order', initial: Object.fromEntries(Object.entries(initial).filter(([, v]) => v !== undefined)) });
      setFormKey((n) => n + 1);
      history.replaceState(null, '', '#pay');
    }
  }, [data, linked]);
  // A link followed while Pay is already open (Pay on a request under Asked of you) fills in the form too.
  useEffect(() => {
    const h = () => {
      if (location.hash.startsWith('#pay?')) {
        setLinked(false);
        scrollTo({ top: 0, behavior: 'smooth' });
      }
    };
    addEventListener('hashchange', h);
    return () => removeEventListener('hashchange', h);
  }, []);
  const live = useMemo(
    () => (data?.transfers ?? []).some((t: any) => t.status === 'requested' || t.status === 'accepted'),
    [data],
  );
  // While the bank is at work, look again every second: the outcome arrives by itself.
  useEffect(() => {
    if (!live) return;
    const h = setInterval(reload, 1000);
    return () => clearInterval(h);
  }, [live, reload]);
  if (!data) return <p className={error ? 'error' : 'muted'}>{error ?? 'Loading…'}</p>;
  const payTo = (payeeId: string) => {
    setStep({ at: 'order', initial: { to: { kind: 'payee', payeeId } } });
    setFormKey((n) => n + 1);
    scrollTo({ top: 0, behavior: 'smooth' });
  };
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Pay and transfer</h1>
          <p className="muted">
            Pay someone or move money between your accounts. The app asks your bank to carry it out and shows what the
            bank does with it.
          </p>
        </div>
      </div>
      <div className="grid2 pay-grid">
        <section className="card pay-card" aria-label="New transfer">
          <ol className="pay-steps" aria-label="Steps">
            {['Fill in', 'Check', 'Sent'].map((s, i) => (
              <li
                key={s}
                className={
                  ['order', 'review', 'sent'].indexOf(step.at === 'planned' ? 'sent' : step.at) >= i ? 'on' : ''
                }
              >
                {s}
              </li>
            ))}
          </ol>
          {step.at === 'order' && (
            <Order
              key={formKey}
              data={data}
              initial={step.initial}
              onCheck={(order, view) => setStep({ at: 'review', order, view })}
            />
          )}
          {step.at === 'review' && (
            <Review
              order={step.order}
              view={step.view}
              onBack={() => setStep({ at: 'order', initial: step.order })}
              onSent={(id) => {
                setStep({ at: 'sent', id });
                reload();
              }}
              onScheduled={(k) => {
                setStep({ at: 'planned', k });
                reload();
              }}
            />
          )}
          {step.at === 'planned' && (
            <Planned
              k={step.k}
              onNew={() => {
                setStep({ at: 'order' });
                setFormKey((n) => n + 1);
              }}
            />
          )}
          {step.at === 'sent' && (
            <Sent
              t={data.transfers.find((t: any) => t.id === step.id)}
              onNew={() => {
                setStep({ at: 'order' });
                setFormKey((n) => n + 1);
              }}
            />
          )}
        </section>
        <div className="pay-side">
          <AskedCard />
          <OwedCard />
          <Scheduled data={data} reload={reload} />
          <Payees data={data} reload={reload} onPay={payTo} />
        </div>
      </div>
      <section className="card">
        <h2>Sent lately</h2>
        <Recent transfers={data.transfers} />
      </section>
    </>
  );
}
