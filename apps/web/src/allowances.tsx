import type { AllowanceCheck, AllowanceItem } from '@patpfm/api-contract';
import { api, money0 } from './api';
import { t } from './i18n';
import { useAction, useData } from './usedata';

const MARK: Record<AllowanceItem['status'], string> = {
  received: '✅',
  possible: '💶',
  check: '🔎',
  unlikely: '➖',
  not_applicable: '➖',
};
/** The lines that are a date to keep, not an allowance. */
const REMINDERS: AllowanceItem['kind'][] = ['student_travel', 'tax_return'];
const LABEL: Record<AllowanceItem['status'], string> = {
  received: t('You get it'),
  possible: t('You may be missing out'),
  check: t('Worth checking'),
  unlikely: t('Probably not'),
  not_applicable: t('Not for you now'),
};

/**
 * The check on Home: care, rent and childcare allowance, each as received, possibly missed, worth
 * checking or not likely, and with them the student travel product and the tax return. A signal from the bank data, not a calculation of what
 * someone is entitled to: that is what the Tax Office's test calculation is for.
 */
export function AllowancesCard() {
  const { data, reload } = useData<AllowanceCheck>('/allowances');
  const { error, run } = useAction(reload);
  if (!data) return null;
  const shown = data.items.filter((i) => i.status !== 'not_applicable');
  if (!shown.length) return null;
  const say = (i: AllowanceItem, answer: AllowanceItem['answer']) =>
    run(api('/allowances/answer', { method: 'POST', body: { kind: i.kind, answer } }));
  const list = (
    <ul className="allowances">
      {shown.map((i) => {
        const open = (i.status === 'possible' || i.status === 'check') && !i.answer;
        return (
          <li key={i.kind} data-allowance={i.kind} data-status={i.status} className={open ? '' : 'muted'}>
            <div>
              <b>
                {open && REMINDERS.includes(i.kind) ? '⏰' : MARK[i.status]} {i.name}
              </b>{' '}
              <span className="small">
                ·{' '}
                {i.answer === 'applied'
                  ? t('Done')
                  : i.answer === 'not_for_me'
                    ? t('Not for you')
                    : (i.label ?? LABEL[i.status])}
              </span>
            </div>
            <div className="small">{i.why}</div>
            {open && (
              <>
                <div className="muted small">
                  {t('It also depends on what the app cannot see: {conditions}', { conditions: i.conditions })}
                </div>
                <div className="row">
                  <a className="button primary" href={i.url} target="_blank" rel="noreferrer">
                    {i.actionLabel}
                  </a>
                  <button onClick={() => say(i, 'applied')}>{i.doneLabel}</button>
                  <button onClick={() => say(i, 'not_for_me')}>{t('Not for me')}</button>
                </div>
              </>
            )}
            {i.answer && i.status !== 'received' && (
              <button className="link small" onClick={() => say(i, null)}>
                {t('Ask me again')}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
  const foot = shown.some((i) => !REMINDERS.includes(i.kind)) ? (
    <p className="muted small">
      {data.incomePerYear === null
        ? data.partner
          ? t(
              'A signal, not a decision: the app sees what comes in after tax, what is on your accounts and what you pay, and compares it with the limits of {year} for two people. The Tax Office (Dienst Toeslagen) decides.',
              { year: data.year },
            )
          : t(
              'A signal, not a decision: the app sees what comes in after tax, what is on your accounts and what you pay, and compares it with the limits of {year} for one person. The Tax Office (Dienst Toeslagen) decides.',
              { year: data.year },
            )
        : data.partner
          ? t(
              'A signal, not a decision: the app sees what comes in after tax (about {income} a year), what is on your accounts and what you pay, and compares it with the limits of {year} for two people. The Tax Office (Dienst Toeslagen) decides.',
              { income: money0(data.incomePerYear), year: data.year },
            )
          : t(
              'A signal, not a decision: the app sees what comes in after tax (about {income} a year), what is on your accounts and what you pay, and compares it with the limits of {year} for one person. The Tax Office (Dienst Toeslagen) decides.',
              { income: money0(data.incomePerYear), year: data.year },
            )}
    </p>
  ) : (
    <p className="muted small">{t('A signal from your bank data, not a decision: the app cannot see everything.')}</p>
  );
  if (!data.open)
    return (
      <details className="card allowances-card" data-allowances="quiet">
        <summary>{t('Allowances and reminders: nothing to check now')}</summary>
        {list}
        {foot}
      </details>
    );
  return (
    <section className="card allowances-card next-step" data-allowances="open">
      <h2>{t('Money you may be missing')}</h2>
      <p>
        {t(
          'Many people never apply for an allowance they have a right to, or miss a date that costs money. This is what your bank data says about yours.',
        )}
      </p>
      {list}
      {error && <p className="error">{error}</p>}
      {foot}
    </section>
  );
}
