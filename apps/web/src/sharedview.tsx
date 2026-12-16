import { useState } from 'react';
import type { SharedView, ShareLink, SharesAnswer } from '@patpfm/api-contract';
import { addMonthsTo, api, day, money, money0, monthYear, todayIs } from './api';
import { plural, rich, t } from './i18n';
import { useAction, useData } from './usedata';

type Account = SharesAnswer['accounts'][number];

/** The user's own accounts as boxes to tick: which of them the other one gets to see. */
function Accounts({
  accounts,
  chosen,
  onChange,
}: {
  accounts: Account[];
  chosen: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <div className="shared-accounts" role="group" aria-label={t('Your accounts to show')}>
      {accounts.map((a) => (
        <label key={a.id} className="check">
          <input
            type="checkbox"
            checked={chosen.includes(a.id)}
            onChange={(e) => onChange(e.target.checked ? [...chosen, a.id] : chosen.filter((x) => x !== a.id))}
          />{' '}
          {a.name}
        </label>
      ))}
    </div>
  );
}

const WHOSE = () => ({ me: t('you'), them: t('the other one'), both: t('joint') });

/** The picture of the chosen accounts together, for one month. */
function View({ link }: { link: ShareLink }) {
  const thisMonth = `${todayIs().slice(0, 8)}01`;
  const [month, setMonth] = useState(thisMonth);
  const { data, error } = useData<SharedView>(`/shared/${link.id}/view?month=${month}`);
  if (!data) return error ? <p className="error">{error}</p> : <p className="muted">{t('Loading…')}</p>;
  const whose = { ...WHOSE(), them: data.with };
  const own = data.paid.me + data.paid.them;
  return (
    <div data-shared-view>
      <div className="seg" role="radiogroup" aria-label={t('Month')}>
        {[thisMonth, addMonthsTo(thisMonth, -1)].map((m) => (
          <button
            key={m}
            role="radio"
            aria-checked={month === m}
            className={month === m ? 'on' : ''}
            onClick={() => setMonth(m)}
          >
            {monthYear(m)}
          </button>
        ))}
      </div>
      <div className="shared-stats">
        <div className="shared-stat">
          <span>{t('In the accounts together')}</span>
          <b data-shared-balance>{money0(data.balance)}</b>
        </div>
        <div className="shared-stat">
          <span>{t('Went out in {month}', { month: monthYear(data.month) })}</span>
          <b>{money0(data.spent)}</b>
        </div>
        <div className="shared-stat">
          <span>{t('Bills in the next 31 days')}</span>
          <b>{money0(data.upcomingTotal)}</b>
        </div>
      </div>

      <h3>{t('Who paid')}</h3>
      {data.spent > 0 ? (
        <>
          <div
            className="shared-bar"
            role="img"
            aria-label={t('You {me}, {name} {them}, joint account {both}', {
              me: money0(data.paid.me),
              name: data.with,
              them: money0(data.paid.them),
              both: money0(data.paid.both),
            })}
          >
            {(['me', 'them', 'both'] as const)
              .filter((k) => data.paid[k] > 0)
              .map((k) => (
                <i key={k} className={k} style={{ width: `${(data.paid[k] / data.spent) * 100}%` }} />
              ))}
          </div>
          <ul className="shared-legend small">
            {(['me', 'them', 'both'] as const).map((k) => (
              <li key={k}>
                <i className={k} /> {k === 'both' ? t('Joint account') : k === 'me' ? t('You') : data.with}:{' '}
                <b>{money0(data.paid[k])}</b>
              </li>
            ))}
          </ul>
          {data.paid.myShare !== null && own > 0 && (
            <p className="muted small" data-shared-share>
              {rich(
                'Of the {amount} paid from your own accounts, you paid <b>{mine}%</b> and {name} <b>{theirs}%</b>.',
                {
                  b: (text) => <b>{text}</b>,
                  amount: money0(own),
                  mine: data.paid.myShare,
                  name: data.with,
                  theirs: 100 - data.paid.myShare,
                },
              )}
            </p>
          )}
        </>
      ) : (
        <p className="muted">{t('Nothing went out of these accounts in this month.')}</p>
      )}

      {data.spending.length > 0 && (
        <>
          <h3>{t('Where it went')}</h3>
          <div className="scroll-x">
            <table className="plain shared-table">
              <thead>
                <tr>
                  <th>{t('Category')}</th>
                  <th className="num">{t('Together')}</th>
                  <th className="num">{t('You')}</th>
                  <th className="num">{data.with}</th>
                  {data.paid.both > 0 && <th className="num">{t('Joint account')}</th>}
                </tr>
              </thead>
              <tbody>
                {data.spending.map((s) => (
                  <tr key={s.name}>
                    <td>
                      {s.icon} {s.name}
                    </td>
                    <td className="num">
                      <b>{money0(s.amount)}</b>
                    </td>
                    <td className="num">{s.me ? money0(s.me) : '–'}</td>
                    <td className="num">{s.them ? money0(s.them) : '–'}</td>
                    {data.paid.both > 0 && <td className="num">{s.both ? money0(s.both) : '–'}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h3>{t('Bills coming up')}</h3>
      {data.upcoming.length ? (
        <ul className="shared-list">
          {data.upcoming.map((u, i) => (
            <li key={i} className="row between">
              <span>
                {u.icon} <b>{u.name}</b>
                <div className="muted small">
                  {day(u.date)} · {whose[u.owner]}
                </div>
              </span>
              <b>{money(u.amount)}</b>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{t('No bills expected on these accounts in the next 31 days.')}</p>
      )}

      <h3>{t('The accounts')}</h3>
      <ul className="shared-list">
        {data.accounts.map((a, i) => (
          <li key={i} className="row between">
            <span>
              <b>{a.name}</b> <span className="muted small">· {whose[a.owner]}</span>
            </span>
            <b>{money(a.balance)}</b>
          </li>
        ))}
      </ul>
      <p className="muted small">
        {t(
          'Both of you see the same totals of the accounts you chose. Single payments are not shown, and an account you did not choose stays yours alone.',
        )}
      </p>
    </div>
  );
}

/** One link: an invitation to answer, one that waits for the other, or the shared view itself. */
function Link({ link, accounts, changed }: { link: ShareLink; accounts: Account[]; changed: () => void }) {
  const [chosen, setChosen] = useState(link.myAccounts);
  const [choosing, setChoosing] = useState(false);
  const { error, run } = useAction(changed);
  const stop = (ask: string) => confirm(ask) && run(api(`/shared/${link.id}`, { method: 'DELETE' }));
  if (link.status === 'invited' && !link.invitedByMe)
    return (
      <section className="card" data-shared-invitation={link.with}>
        <h2>{t('{name} asks to share accounts with you', { name: link.with })}</h2>
        <p>
          {plural(
            link.theirAccounts,
            '{name} shows {n} account. Choose which of yours {name} gets to see: you both see what is in them together, what went out per category and the bills coming up. Not the single payments.',
            '{name} shows {n} accounts. Choose which of yours {name} gets to see: you both see what is in them together, what went out per category and the bills coming up. Not the single payments.',
            { name: link.with },
          )}
        </p>
        <Accounts accounts={accounts} chosen={chosen} onChange={setChosen} />
        <div className="row">
          <button
            className="primary"
            disabled={!chosen.length}
            onClick={() => run(api(`/shared/${link.id}/accept`, { method: 'POST', body: { accountIds: chosen } }))}
          >
            {t('Share these accounts')}
          </button>
          <button onClick={() => run(api(`/shared/${link.id}`, { method: 'DELETE' }))}>{t('No, thanks')}</button>
        </div>
        {error && <p className="error">{error}</p>}
      </section>
    );
  if (link.status === 'invited')
    return (
      <section className="card" data-shared-waiting={link.with}>
        <h2>{t('Waiting for {name}', { name: link.with })}</h2>
        <p className="muted">
          {t('{name} sees your question under Shared and chooses the accounts to show. Until then nothing is shared.', {
            name: link.with,
          })}
        </p>
        <button onClick={() => run(api(`/shared/${link.id}`, { method: 'DELETE' }))}>{t('Take it back')}</button>
        {error && <p className="error">{error}</p>}
      </section>
    );
  return (
    <section className="card" data-shared-with={link.with}>
      <div className="row between">
        <h2>{t('You and {name}', { name: link.with })}</h2>
        <span className="row">
          <button className="link" onClick={() => setChoosing(!choosing)} aria-expanded={choosing}>
            {t('Your accounts in it')}
          </button>
          <button
            className="link"
            onClick={() =>
              stop(
                t('Stop sharing with {name}? Neither of you sees the accounts of the other any more.', {
                  name: link.with,
                }),
              )
            }
          >
            {t('Stop sharing')}
          </button>
        </span>
      </div>
      {choosing && (
        <div className="shared-choose" data-shared-choose>
          <Accounts accounts={accounts} chosen={chosen} onChange={setChosen} />
          <button
            className="primary"
            onClick={() =>
              run(api(`/shared/${link.id}/accounts`, { method: 'PUT', body: { accountIds: chosen } })).then(
                (ok) => ok && setChoosing(false),
              )
            }
          >
            {t('Save')}
          </button>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      <View key={link.myAccounts.join()} link={link} />
    </section>
  );
}

/** The form to ask someone: their sign-in name and the accounts to show them. */
function Invite({ accounts, changed }: { accounts: Account[]; changed: () => void }) {
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const { error, run } = useAction(changed);
  const ask = () =>
    run(api('/shared', { method: 'POST', body: { name, accountIds: chosen } })).then((ok) => {
      if (ok) {
        setName('');
        setChosen([]);
      }
    });
  return (
    <section className="card" data-shared-invite>
      <h2>{t('Share accounts with someone')}</h2>
      <p className="muted">
        {t(
          'For a partner or housemates who also use the app: you each choose accounts to show, and both see them together: what is in them, what went out per category, who paid, and the bills coming up. Either of you can stop at any moment.',
        )}
      </p>
      <label>
        {t('The name they sign in with')}
        <input value={name} maxLength={80} autoComplete="off" onChange={(e) => setName(e.target.value)} />
      </label>
      <p className="small">{t('Your accounts to show (you can change this later):')}</p>
      <Accounts accounts={accounts} chosen={chosen} onChange={setChosen} />
      <button className="primary" disabled={!name.trim() || !chosen.length} onClick={ask}>
        {t('Ask to share')}
      </button>
      {error && <p className="error">{error}</p>}
    </section>
  );
}

/** The page Shared: the people you share accounts with, the questions that wait, and the form to ask someone. */
export function SharedPage() {
  const { data, error, reload } = useData<SharesAnswer>('/shared');
  if (!data) return error ? <p className="error">{error}</p> : <p className="muted">{t('Loading…')}</p>;
  return (
    <div className="shared-page">
      <h1>{t('Shared')}</h1>
      {data.links.map((l) => (
        <Link key={`${l.id}-${l.status}-${l.myAccounts.join()}`} link={l} accounts={data.accounts} changed={reload} />
      ))}
      <Invite accounts={data.accounts} changed={reload} />
    </div>
  );
}

/** On Home: a question that waits for an answer, or the way to the shared view. Nothing when the user shares with no one. */
export function SharedCard() {
  const { data } = useData<SharesAnswer>('/shared');
  const asked = data?.links.filter((l) => l.status === 'invited' && !l.invitedByMe) ?? [];
  const active = data?.links.filter((l) => l.status === 'active') ?? [];
  if (!asked.length && !active.length) return null;
  return (
    <section className="card shared-card" data-shared-card>
      {asked.map((l) => (
        <p key={l.id}>
          <b>{t('{name} asks to share accounts with you', { name: l.with })}</b> <a href="#shared">{t('Answer ›')}</a>
        </p>
      ))}
      {active.length > 0 && (
        <p>
          🤝 {t('You share accounts with {names}.', { names: active.map((l) => l.with).join(', ') })}{' '}
          <a href="#shared">{t('Open the shared view ›')}</a>
        </p>
      )}
    </section>
  );
}
