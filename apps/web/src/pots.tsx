import { useEffect, useState } from 'react';
import type { AnswerOf, PotAccount, Pots, PotsAnswer, PotView } from '@patpfm/api-contract';
import { api, money } from './api';
import { t } from './i18n';
import { useAction, useData } from './usedata';

const euros = (v: string) => Math.round(Number(String(v).replace(',', '.')) * 100);
const FREE = 'free';
const key = (p: PotView) => `${p.kind}:${p.id}`;
const ref = (a: PotAccount, k: string) => {
  const p = a.pots.find((p) => key(p) === k);
  return p ? { kind: p.kind, id: p.id } : null;
};

/** One savings account: what is in each pot, what is free, and the forms to move money and add a pot. */
function Account({ a, changed }: { a: PotAccount; changed: (note?: string) => void }) {
  const [form, setForm] = useState<'move' | 'new' | null>(null);
  const [from, setFrom] = useState(FREE);
  const [to, setTo] = useState(FREE);
  const [amount, setAmount] = useState('');
  const [name, setName] = useState('');
  const { error, run } = useAction(() => undefined);
  const open = (f: string, t: string) => {
    setFrom(f);
    setTo(t);
    setAmount('');
    setForm('move');
  };
  const done = (note?: string) => {
    setForm(null);
    setAmount('');
    setName('');
    changed(note);
  };
  const move = () =>
    run(
      api<AnswerOf<typeof Pots.move, 200>>('/pots/move', {
        method: 'POST',
        body: { accountId: a.id, from: ref(a, from), to: ref(a, to), amount: euros(amount) },
      }).then((r) => done(r.nudges ? t('Milestone reached: see your nudges 🔔') : '')),
    );
  const add = () =>
    run(
      api('/pots', { method: 'POST', body: { accountId: a.id, name, amount: euros(amount || '0') } }).then(() =>
        done(),
      ),
    );
  const rename = (p: PotView) => {
    const next = prompt(t('Name of the pot'), p.name)?.trim();
    if (next && next !== p.name)
      run(api(`/pots/${p.id}`, { method: 'PATCH', body: { name: next } }).then(() => changed()));
  };
  const remove = (p: PotView) =>
    confirm(
      p.balance
        ? t('Remove the pot "{pot}"? The {amount} in it stays in {account}, in no pot.', {
            pot: p.name,
            amount: money(p.balance),
            account: a.name,
          })
        : t('Remove the pot "{pot}"?', { pot: p.name }),
    ) && run(api(`/pots/${p.id}`, { method: 'DELETE' }).then(() => changed()));
  const release = (p: PotView) =>
    run(api(`/pots/goals/${p.id}`, { method: 'PUT', body: { accountId: null } }).then(() => changed()));
  const places = (
    <>
      <option value={FREE}>{t('Not in a pot ({amount})', { amount: money(a.free) })}</option>
      {a.pots.map((p) => (
        <option key={key(p)} value={key(p)}>
          {p.name} ({money(p.balance)})
        </option>
      ))}
    </>
  );
  const share = (v: number) => (a.balance > 0 ? Math.min(100, (v / Math.max(a.balance, a.inPots)) * 100) : 0);
  return (
    <div className="pot-account" data-pot-account={a.name}>
      <div className="pot-line">
        <b>{a.name}</b>
        <b>{money(a.balance)}</b>
      </div>
      <span
        className="pot-bar"
        role="img"
        aria-label={t('{inPots} in pots, {free} not in a pot', { inPots: money(a.inPots), free: money(a.free) })}
        data-pot-bar
      >
        {a.pots
          .filter((p) => p.balance > 0)
          .map((p, i) => (
            <i key={key(p)} className={`s${i % 5}`} style={{ width: `${share(p.balance)}%` }} title={p.name} />
          ))}
      </span>
      {a.short > 0 && (
        <p className="error small" data-pot-short>
          {t(
            'The pots hold {amount} more than there is in {account}. Take that out of a pot, or it is money you do not have.',
            { amount: money(a.short), account: a.name },
          )}
        </p>
      )}
      <ul className="pot-list">
        {a.pots.map((p) => (
          <li key={key(p)} data-pot={p.name}>
            <span>
              <i className={`pot-dot s${a.pots.filter((x) => x.balance > 0).indexOf(p) % 5}`} />
              {p.kind === 'goal' ? '🎯' : '🫙'} {p.name}
              {p.kind === 'goal' && <span className="muted small"> · {t('goal')}</span>}
              <br />
              <span className="pot-actions small">
                <button className="link" onClick={() => open(FREE, key(p))}>
                  {t('Put in')}
                </button>
                {p.balance > 0 && (
                  <button className="link" onClick={() => open(key(p), FREE)}>
                    {t('Take out')}
                  </button>
                )}
                {p.kind === 'pot' ? (
                  <>
                    <button className="link" onClick={() => rename(p)}>
                      {t('Rename')}
                    </button>
                    <button className="link" onClick={() => remove(p)}>
                      {t('Remove')}
                    </button>
                  </>
                ) : (
                  <button className="link" onClick={() => release(p)}>
                    {t('Not in this account')}
                  </button>
                )}
              </span>
            </span>
            <span className="pot-amount">
              <b>{money(p.balance)}</b>
              {p.target !== null && (
                <span className="muted small"> {t('of {target}', { target: money(p.target) })}</span>
              )}
            </span>
          </li>
        ))}
        <li className="pot-free" data-pot-free>
          <span>{t('Not in a pot')}</span>
          <b>{money(a.free)}</b>
        </li>
      </ul>
      {form === 'move' && (
        <div className="pot-form" data-pot-move>
          <label>
            {t('Amount')}
            <input
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              autoFocus
            />
          </label>
          <label>
            {t('From')}
            <select value={from} onChange={(e) => setFrom(e.target.value)}>
              {places}
            </select>
          </label>
          <label>
            {t('To')}
            <select value={to} onChange={(e) => setTo(e.target.value)}>
              {places}
            </select>
          </label>
          <div className="row">
            <button className="primary" onClick={move}>
              {t('Move')}
            </button>
            <button onClick={() => setForm(null)}>{t('Cancel')}</button>
          </div>
        </div>
      )}
      {form === 'new' && (
        <div className="pot-form" data-pot-new>
          <label>
            {t('Name')}
            <input
              placeholder={t('Buffer')}
              value={name}
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </label>
          <label>
            {t('Put in now')}
            <input inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <div className="row">
            <button className="primary" onClick={add}>
              {t('Add pot')}
            </button>
            <button onClick={() => setForm(null)}>{t('Cancel')}</button>
          </div>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {!form && (
        <div className="row">
          <button onClick={() => setForm('new')}>{t('+ Add a pot')}</button>
          {a.pots.length > 1 && (
            <button onClick={() => open(key(a.pots[0]!), key(a.pots[1]!))}>{t('Move between pots')}</button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Savings pots on Goals: each savings account divided over the goals kept in it and pots without a
 * target, with what is left in no pot. `tick` changes when a goal changed elsewhere on the page.
 */
export function PotsCard({ tick, onGoalsChanged }: { tick: number; onGoalsChanged: () => void }) {
  const { data, reload } = useData<PotsAnswer>('/pots');
  const [note, setNote] = useState('');
  const { error, run } = useAction(() => undefined);
  useEffect(() => {
    if (tick) reload();
  }, [tick, reload]);
  if (!data?.accounts.length) return null;
  const changed = (n?: string) => {
    setNote(n ?? '');
    reload();
    onGoalsChanged();
  };
  const keep = (g: PotView, accountId: string) =>
    run(api(`/pots/goals/${g.id}`, { method: 'PUT', body: { accountId } }).then(() => changed()));
  return (
    <section className="card pots" id="goals-pots" data-pots>
      <h2>{t('Savings pots')}</h2>
      <p className="muted small">
        {t(
          'See what the money in your savings account is for. Keep a goal in the account, or add a pot for something without a target, like a buffer. Nothing moves at your bank: the pots are your own division.',
        )}
      </p>
      {data.accounts.map((a) => (
        <Account key={a.id} a={a} changed={changed} />
      ))}
      {data.loose.length > 0 && (
        <div className="pot-loose" data-pot-loose>
          <p className="muted small">{t('Goals that are not kept in a savings account yet:')}</p>
          <ul className="pot-list">
            {data.loose.map((g) => (
              <li key={g.id} data-loose={g.name}>
                <span>
                  🎯 {g.name} <span className="muted small">· {money(g.balance)}</span>
                </span>
                {data.accounts.length === 1 ? (
                  <button className="link" onClick={() => keep(g, data.accounts[0]!.id)}>
                    {t('Keep in {account}', { account: data.accounts[0]!.name })}
                  </button>
                ) : (
                  <select
                    value=""
                    aria-label={t('Keep {goal} in', { goal: g.name })}
                    onChange={(e) => e.target.value && keep(g, e.target.value)}
                  >
                    <option value="">{t('Keep in…')}</option>
                    {data.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {note && <p className="small">{note}</p>}
    </section>
  );
}
