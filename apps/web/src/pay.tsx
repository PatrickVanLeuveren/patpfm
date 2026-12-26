import { Arranged, useShows } from './layout';
import { useEffect, useMemo, useState } from 'react';
import { addDaysTo, api, day, dayLong, dayOf, money, todayIs } from './api';
import { locale, plural, rich, t } from './i18n';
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
  new Date(s).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const PURPOSE: Record<string, [string, string]> = {
  payment: ['💸', t('Payment')],
  own_transfer: ['🔁', t('Between your accounts')],
  pay_yourself_first: ['🎯', t('To your goals')],
  bill_cover: ['🛟', t('Bill cover')],
};
const STATUS: Record<string, [string, string]> = {
  requested: [t('Asked'), 'wait'],
  accepted: [t('Bank accepted'), 'wait'],
  executed: [t('Done'), 'good'],
  rejected: [t('Refused'), 'bad'],
  failed: [t('Failed'), 'bad'],
  expired: [t('No answer'), 'bad'],
};
const CHECK: Record<string, [string, string, string]> = {
  match: ['✓', 'good', t('The name matches this account')],
  close_match: ['≈', 'warn', t('The name is close to the name the bank has')],
  no_match: ['✕', 'bad', t('The name does not match this account')],
  not_possible: ['?', 'muted', t('The name could not be checked')],
};

const localDay = (d = new Date()) => dayOf(d);
const plusDays = (n: number) => addDaysTo(todayIs(), n);
const CADENCE: Record<string, string> = {
  weekly: t('Every week'),
  four_weekly: t('Every 4 weeks'),
  monthly: t('Every month'),
  quarterly: t('Every quarter'),
  half_yearly: t('Every half year'),
  yearly: t('Every year'),
};
/** "Once on 18 Dec" or "Every month from 13 Dec until 13 Mar". */
const whenText = (w: {
  start?: string;
  nextDate?: string;
  cadence: string | null;
  end?: string | null;
  endDate?: string | null;
}) => {
  const first = w.start ?? w.nextDate!,
    end = w.end ?? w.endDate;
  if (!w.cadence) return t('Once on {date}', { date: dayLong(first) });
  const cadence = CADENCE[w.cadence] ?? w.cadence;
  return end
    ? t('{cadence} from {start} until {end}', { cadence, start: day(first), end: day(end) })
    : t('{cadence} from {start}', { cadence, start: day(first) });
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
    <div
      className="bal"
      role="img"
      aria-label={t('{label}: {before} now, {after} after', { label, before: money(before), after: money(after) })}
    >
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
        setIbanNote({ ok: true, text: t('Account number is valid') });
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
      return setError({ error: t('Fill in an amount, for example 25 or 12,50'), field: 'amount' });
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
        <legend>{t('From')}</legend>
        <div className="acc-pick" role="radiogroup" aria-label={t('Pay from')}>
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
                  {a.type === 'savings' ? t('savings · to your own accounts') : iban4(a.ref)}
                </small>
              </button>
            ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>{t('To')}</legend>
        <div className="seg" role="tablist" aria-label={t('Who you pay')}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'other'}
            className={mode === 'other' ? 'on' : ''}
            disabled={!toOthers}
            title={toOthers ? '' : t('A savings account only pays out to your own accounts')}
            onClick={() =>
              setTo(
                data.payees.length
                  ? { kind: 'payee', payeeId: data.payees[0].id }
                  : { kind: 'new', name: '', iban: '' },
              )
            }
          >
            {t('Someone else')}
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
            {t('My own account')}
          </button>
        </div>
        {mode === 'own' ? (
          <div className="acc-pick" role="radiogroup" aria-label={t('Transfer to')}>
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
                <small className="muted">{a.type === 'credit_card' ? t('pay off the card') : iban4(a.ref)}</small>
              </button>
            ))}
          </div>
        ) : (
          <>
            <div className="payee-pick" role="radiogroup" aria-label={t('Pay to')}>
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
                  <b>{t('Someone new')}</b>
                  <small className="muted">{t('name and account number')}</small>
                </span>
              </button>
            </div>
            {to.kind === 'new' && (
              <div className="new-payee">
                <label>
                  {t('Name')}
                  <input
                    className={bad('name')}
                    autoComplete="off"
                    maxLength={70}
                    value={to.name}
                    onChange={(e) => setTo({ ...to, name: e.target.value })}
                    placeholder={t('As the account is in')}
                  />
                </label>
                <label>
                  {t('Account number (IBAN)')}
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
                    placeholder={t('NL00 BANK 0123 4567 89')}
                  />
                </label>
                <p className="small muted sample-iban">
                  {t('No account number at hand?')}{' '}
                  <button
                    type="button"
                    className="link"
                    data-sample-iban
                    onClick={() => {
                      setTo({ ...to, name: to.name || t('Sam Example'), iban: sampleIban() });
                      setIbanNote({
                        ok: true,
                        text: t('A made-up account number (bank code DEMO): valid, but no real bank has it'),
                      });
                    }}
                  >
                    {t('Make up an example IBAN')}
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
                    {rich('Example data: type a name a little differently to see the name check at work. Try {names}', {
                      names: data.examples.map((x: any, i: number) => (
                        <span key={x.iban}>
                          {i ? (i === data.examples.length - 1 ? ` ${t('or')} ` : ', ') : ''}
                          <button
                            type="button"
                            className="link"
                            onClick={() => {
                              setTo({ kind: 'new', name: x.holder, iban: iban4(x.iban) });
                              setIbanNote({ ok: true, text: t('Account number is valid') });
                            }}
                          >
                            {x.holder}
                          </button>
                        </span>
                      )),
                    })}
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </fieldset>
      <div className="row form-row pay-amount">
        <label>
          {t('Amount')}
          <span className="unit-input big">
            <span>€</span>
            <input
              className={bad('amount')}
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0,00"
              aria-label={t('Amount in euros')}
            />
          </span>
        </label>
        <label className="grow">
          {t('Description')}{' '}
          <span className="muted small">{t('(optional, {n} left)', { n: 140 - description.length })}</span>
          <input
            className={bad('description')}
            maxLength={140}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('What it is for')}
          />
        </label>
      </div>
      <fieldset className="pay-when">
        <legend>{t('When')}</legend>
        <div className="seg" role="tablist" aria-label={t('When to pay')}>
          {(
            [
              ['now', t('Now')],
              ['later', t('Later')],
              ['repeat', t('Repeat')],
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
              {t('On')}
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
              {t('Your bank is asked on that day. Until then it counts in Coming up and in free to spend.')}
            </p>
          </div>
        )}
        {when.kind === 'repeat' && (
          <div className="row form-row when-row">
            <label>
              {t('How often')}
              <select value={when.cadence} onChange={(e) => setWhen({ ...when, cadence: e.target.value })}>
                {(data.cadences ?? Object.keys(CADENCE)).map((c: string) => (
                  <option key={c} value={c}>
                    {CADENCE[c] ?? c}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('First on')}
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
              {t('Until')} <span className="muted small">{t('(optional)')}</span>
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
          {busy ? t('Checking…') : t('Check')}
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
        aria-label={t('{amount} from {from} to {to}', {
          amount: money(view.amount),
          from: view.from.name,
          to: other ? (name ?? '') : view.to.name,
        })}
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
          <small className="muted">{view.description || t('no description')}</small>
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
              {rich('The bank knows this account as <b>{holder}</b>.', {
                b: (text) => <b>{text}</b>,
                holder: nc.holder,
              })}{' '}
              <button
                type="button"
                className="link"
                onClick={() => {
                  setName(nc.holder);
                  setAccept(true);
                }}
              >
                {t('Use that name')}
              </button>
            </p>
          )}
          {nc.result === 'close_match' && name !== order.name && (
            <p className="small">{t('Using the name the bank has: {name}.', { name: name ?? '' })}</p>
          )}
          {nc.result === 'no_match' && (
            <p className="small">
              {t(
                'Check the name and the account number with the person you pay. Money sent to the wrong account is hard to get back.',
              )}
            </p>
          )}
          {nc.result === 'not_possible' && (
            <p className="small">
              {t('The bank of this account could not check the name. Make sure the account number is right.')}
            </p>
          )}
          {mustAccept && (
            <label className="check-row small">
              <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} />{' '}
              {t('I checked it and want to pay anyway')}
            </label>
          )}
        </div>
      )}
      {view.when && (
        <div className="when-box" data-when>
          <b>🗓️ {whenText(view.when)}</b>
          {view.when.cadence && (
            <div className="muted small">
              {t('Next dates: {dates}', {
                dates:
                  view.when.nextDates.map((d: string) => day(d)).join(', ') +
                  (view.when.nextDates.length === 3 ? ', …' : ''),
              })}
            </div>
          )}
          <div className="muted small">
            {view.when.timesThisPeriod
              ? plural(
                  view.when.timesThisPeriod,
                  'Once before your next payday, so free to spend counts it from now.',
                  '{n} times before your next payday, so free to spend counts it from now.',
                )
              : t('After your next payday, so free to spend this month stays as it is.')}{' '}
            {t('Your bank is asked on each date; you can pause, change or cancel it until then.')}
          </div>
        </div>
      )}
      <div className="bals">
        {!view.when && <BalanceBar label={view.from.name} before={view.from.balance} after={view.from.balanceAfter} />}
        {!view.when && view.to.kind === 'own' && (
          <BalanceBar label={view.to.name} before={view.to.balance} after={view.to.balanceAfter} />
        )}
        {view.freeToSpend && view.freeToSpend.after !== view.freeToSpend.now && (
          <BalanceBar
            label={t('Free to spend until payday')}
            before={view.freeToSpend.now}
            after={view.freeToSpend.after}
          />
        )}
      </div>
      {view.warnings.map((w: string) => (
        <p key={w} className="notice-line small" role="note">
          ⚠️ {w}
        </p>
      ))}
      {other && order.name !== undefined && (
        <label className="check-row small">
          <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />{' '}
          {t('Save {name} as a payee', { name: name ?? '' })}
        </label>
      )}
      {other && (
        <label className="confirm-pw">
          {t('Confirm with your password')}
          <input
            type="password"
            autoComplete="current-password"
            className={error?.field === 'password' ? 'invalid' : ''}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <span className="muted small">
            {t(
              'Your bank asks for this, or for your fingerprint, before money goes to someone else. Here it is your sign-in password.',
            )}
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
          {t('Change')}
        </button>
        <button className="primary" disabled={busy || (other && !password) || (mustAccept && !accept)}>
          {busy
            ? t('Sending…')
            : view.when
              ? t('Schedule {amount}', { amount: money(view.amount) })
              : t('Send {amount}', { amount: money(view.amount) })}
        </button>
      </div>
    </form>
  );
}

/** After sending: the request at the bank, step by step, until the outcome is in. */
function Sent({ t: tr, onNew }: { t: any; onNew: () => void }) {
  if (!tr) return <p className="muted">{t('Sending…')}</p>;
  const busy = tr.status === 'requested' || tr.status === 'accepted';
  const failed = ['rejected', 'failed', 'expired'].includes(tr.status);
  return (
    <div className="pay-sent" data-pay-sent={tr.status} role="status" aria-live="polite">
      <div className={`sent-mark ${failed ? 'bad' : busy ? 'busy' : 'good'}`} aria-hidden="true">
        {failed ? '!' : busy ? '…' : '✓'}
      </div>
      <h3>
        {failed
          ? t('Not sent')
          : busy
            ? t('Sending {amount} to {name}', { amount: money(tr.amount), name: tr.toAccount })
            : t('{amount} sent to {name}', { amount: money(tr.amount), name: tr.toAccount })}
      </h3>
      <ol className="steps" aria-label={t('Progress of your transfer')}>
        <li className="done">{t('Asked')}</li>
        <li className={tr.status === 'requested' ? 'now' : failed && tr.status !== 'rejected' ? '' : 'done'}>
          {t('Bank accepted')}
        </li>
        <li className={tr.status === 'accepted' ? 'now' : tr.status === 'executed' ? 'done' : ''}>
          {t('Money moved')}
        </li>
      </ol>
      <p className="muted small">
        {failed
          ? t('{reason} Nothing was moved.', { reason: tr.reason ?? t('The bank did not carry it out.') })
          : busy
            ? t(
                'Your bank is carrying it out. You can leave this page: the outcome comes in by itself, and as a nudge if it fails.',
              )
            : tr.bankReference
              ? t('From {account} · bank reference {reference}. Your balance and free to spend follow.', {
                  account: tr.fromAccount,
                  reference: tr.bankReference,
                })
              : t('From {account}. Your balance and free to spend follow.', { account: tr.fromAccount })}
      </p>
      {!busy && (
        <div className="row end">
          <button className="primary" onClick={onNew}>
            {t('New transfer')}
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
        <h2>{t('Payees')}</h2>
        {!adding && (
          <button className="small" onClick={() => setAdding({ name: '', iban: '' })}>
            {t('+ Add')}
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
            placeholder={t('Name')}
            maxLength={70}
            value={adding.name}
            onChange={(e) => setAdding({ ...adding, name: e.target.value })}
          />
          <input
            className="mono"
            placeholder={t('IBAN')}
            value={adding.iban}
            onChange={(e) => setAdding({ ...adding, iban: e.target.value })}
          />
          <button
            type="button"
            className="link small"
            data-sample-iban
            title={t('A made-up but valid account number (bank code DEMO)')}
            onClick={() => setAdding({ ...adding, name: adding.name || t('Sam Example'), iban: sampleIban() })}
          >
            {t('Example IBAN')}
          </button>
          <button className="primary" disabled={!adding.name.trim() || !adding.iban.trim()}>
            {t('Add')}
          </button>
          <button type="button" onClick={() => setAdding(null)}>
            {t('Cancel')}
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
          {t(
            'People and companies you pay show up here. Tick "Save as a payee" when you pay someone new, or add one here.',
          )}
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
                      aria-label={t('Name')}
                      onKeyDown={(e) => e.key === 'Escape' && setEdit(null)}
                    />
                  </form>
                ) : (
                  <b>{p.name}</b>
                )}
                <div className="muted small mono">{iban4(p.iban)}</div>
                <div className="small">
                  {p.nameCheck && <NameBadge result={p.nameCheck} holder={p.holderName} />}
                  {p.lastPaidAt && (
                    <span className="muted">{` · ${t('last paid {when}', { when: when(p.lastPaidAt) })}`}</span>
                  )}
                </div>
              </div>
              <div className="payee-actions">
                <button className="small primary" onClick={() => onPay(p.id)}>
                  {t('Pay')}
                </button>
                <button className="link small" onClick={() => setEdit(edit === p.id ? null : p.id)}>
                  {edit === p.id ? t('Cancel') : t('Rename')}
                </button>
                <button
                  className="link small"
                  onClick={() =>
                    confirm(t('Remove {name} from your payees? Payments made to them stay.', { name: p.name })) &&
                    run(api(`/payees/${p.id}`, { method: 'DELETE' }))
                  }
                >
                  {t('Remove')}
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
      <h3>{t('{amount} to {name} is scheduled', { amount: money(k.amount), name: k.toName })}</h3>
      <p>
        <b>{whenText(k)}</b>
      </p>
      <p className="muted small">
        {k.lastRequest
          ? t('The first one is on its way now; you see it under Sent lately.')
          : t('Next: {date}.', { date: dayLong(k.nextDate) })}{' '}
        {t(
          'It counts in Coming up, the outlook and free to spend. You find it under Scheduled, where you can pause, change or cancel it.',
        )}
      </p>
      <div className="row end">
        <button className="primary" onClick={onNew}>
          {t('New transfer')}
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
            title={t('Your bank told us about this payment order. Change or cancel it at your bank.')}
          >
            {t('at your bank')}
          </span>
        )}
        {k.paused && <span className="status-chip wait">{t('paused')}</span>}
        <div className="muted small">
          {[
            k.cadence ? CADENCE[k.cadence] : t('Once'),
            k.paused
              ? t('paused, next would be {date}', { date: dayLong(k.nextDate) })
              : t('next {date}', { date: dayLong(k.nextDate) }),
            k.endDate && t('until {date}', { date: day(k.endDate) }),
            t('from {account}', { account: k.fromAccount }),
            k.description,
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
        {failed && (
          <div className="small neg">
            {t('{date}: {reason}. That date was skipped.', {
              date: day(k.lastRequest.dueOn),
              reason: (k.lastRequest.reason ?? t('not carried out')).replace(/\.$/, ''),
            })}
          </div>
        )}
        {edit && (
          <form className="sched-edit" onSubmit={save}>
            <label>
              {t('Amount')}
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
              {t('Next on')}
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
                {t('Until')}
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
                {t('Password')}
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
                {t('Save')}
              </button>
              <button
                type="button"
                className="small"
                onClick={() => {
                  setEdit(null);
                  setError(null);
                }}
              >
                {t('Cancel')}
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
              {k.paused ? t('Resume') : t('Pause')}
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
              {t('Change')}
            </button>
            <button
              className="link small"
              disabled={busy}
              onClick={() =>
                confirm(
                  k.cadence
                    ? t('Cancel all future payments of {amount} to {name}?', {
                        amount: money(k.amount),
                        name: k.toName,
                      })
                    : t('Cancel the payment of {amount} to {name}?', { amount: money(k.amount), name: k.toName }),
                ) && run(api(`/scheduled/${k.id}`, { method: 'DELETE' }))
              }
            >
              {t('Cancel')}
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
        <h2>{t('Scheduled')}</h2>
        {perMonth > 0 && (
          <span className="muted small">{t('about {amount} a month', { amount: money(Math.round(perMonth)) })}</span>
        )}
      </div>
      {!list.length ? (
        <p className="muted">
          {rich(
            'Nothing planned. Choose <b>Later</b> or <b>Repeat</b> under <i>When</i> to pay on a later date or every month.',
            { b: (text) => <b>{text}</b>, i: (text) => <i>{text}</i> },
          )}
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
  if (!transfers.length) return <p className="muted">{t('Nothing sent yet.')}</p>;
  return (
    <ul className="transfer-list">
      {transfers.slice(0, 12).map((tr) => {
        const [icon, kind] = PURPOSE[tr.purpose] ?? ['💶', tr.purpose];
        const [label, tone] = STATUS[tr.status] ?? [tr.status, 'muted'];
        return (
          <li key={tr.id} data-transfer={tr.status}>
            <span className="ava" aria-hidden="true">
              {icon}
            </span>
            <div className="grow">
              <b>{tr.toAccount}</b>
              {tr.scheduledId && (
                <span className="status-chip" title={t('Scheduled for {date}', { date: tr.dueOn })}>
                  {t('scheduled')}
                </span>
              )}
              <div className="muted small">
                {[kind, t('from {account}', { account: tr.fromAccount }), when(tr.requestedAt), tr.description]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
              {['rejected', 'failed', 'expired'].includes(tr.status) && tr.reason && (
                <div className="small neg">{tr.reason}</div>
              )}
            </div>
            <div className="right">
              <b className="num">{money(tr.amount)}</b>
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
  // Next to the form: what the layout shows of these. With none of them the form has the row.
  const side = useShows('pay', ['asked', 'owed', 'scheduled', 'payees']);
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
    () => (data?.transfers ?? []).some((x: any) => x.status === 'requested' || x.status === 'accepted'),
    [data],
  );
  // While the bank is at work, look again every second: the outcome arrives by itself.
  useEffect(() => {
    if (!live) return;
    const h = setInterval(reload, 1000);
    return () => clearInterval(h);
  }, [live, reload]);
  if (!data) return <p className={error ? 'error' : 'muted'}>{error ?? t('Loading…')}</p>;
  const payTo = (payeeId: string) => {
    setStep({ at: 'order', initial: { to: { kind: 'payee', payeeId } } });
    setFormKey((n) => n + 1);
    scrollTo({ top: 0, behavior: 'smooth' });
  };
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t('Pay and transfer')}</h1>
          <p className="muted">
            {t(
              'Pay someone or move money between your accounts. The app asks your bank to carry it out and shows what the bank does with it.',
            )}
          </p>
        </div>
      </div>
      <div className={side ? 'grid2 pay-grid' : 'pay-grid'}>
        <section className="card pay-card" aria-label={t('New transfer')}>
          <ol className="pay-steps" aria-label={t('Steps')}>
            {[t('Fill in'), t('Check'), t('Sent')].map((s, i) => (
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
              t={data.transfers.find((x: any) => x.id === step.id)}
              onNew={() => {
                setStep({ at: 'order' });
                setFormKey((n) => n + 1);
              }}
            />
          )}
        </section>
        {side && (
          <div className="pay-side">
            <Arranged
              page="pay"
              parts={{
                asked: <AskedCard />,
                owed: <OwedCard />,
                scheduled: <Scheduled data={data} reload={reload} />,
                payees: <Payees data={data} reload={reload} onPay={payTo} />,
              }}
            />
          </div>
        )}
      </div>
      <Arranged
        page="pay"
        parts={{
          recent: (
            <section className="card">
              <h2>{t('Sent lately')}</h2>
              <Recent transfers={data.transfers} />
            </section>
          ),
        }}
      />
    </>
  );
}
