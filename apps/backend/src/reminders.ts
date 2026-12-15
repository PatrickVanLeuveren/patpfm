/**
 * Two things next to the allowances that cost young people money when forgotten, shown in the same
 * check on Home:
 *
 * - **The student travel product.** It does not stop by itself when the study ends: the student
 *   stops it at a pick-up machine, and DUO fines every half month it stays on the card. When the
 *   student finance stops coming in, the app says so once. While it comes in and public transport
 *   is paid for, the app asks to check that the product is on the card.
 * - **The tax return.** From 1 March until 1 May the return over the last year can be filed.
 *   Someone with a side job or who worked part of the year often gets wage tax back, and only by
 *   filing. The app reminds when the period opens and two weeks before it closes.
 *
 * Signals from the bank data, as the allowances are: the app does not know whether someone studies.
 */
import { addDays, toDate, type Day } from './dates.js';
import type { Client } from './db.js';
import { t } from './i18n.js';
import { locale } from './language.js';
import { money0 } from './values.js';

export type CheckKind = 'care' | 'rent' | 'childcare' | 'student_travel' | 'tax_return';
export const CHECK_KINDS: CheckKind[] = ['care', 'rent', 'childcare', 'student_travel', 'tax_return'];
export type CheckStatus = 'received' | 'possible' | 'check' | 'unlikely' | 'not_applicable';
export type CheckAnswer = 'applied' | 'not_for_me';

/** One line of the check on Home: an allowance, the student travel product or the tax return. */
export interface CheckItem {
  kind: CheckKind;
  name: string;
  status: CheckStatus;
  /** What the status means here, where the usual words of the status do not fit. */
  label: string | null;
  /** One or two sentences: what the app sees and what follows from it. */
  why: string;
  /** With `received`: the last amount. */
  receivedPerMonth: number | null;
  /** The most it can be per month, where that is one figure. */
  maxPerMonth: number | null;
  /** What it depends on that the app cannot see. */
  conditions: string;
  /** Where it is arranged, and what the button to there says. */
  url: string;
  actionLabel: string;
  /** What the button says that closes it for this year. */
  doneLabel: string;
  answer: CheckAnswer | null;
}

/** Student finance that has not come in for this long has stopped: it is paid every month. */
export const FINANCE_STOPPED_DAYS = 45;
/** Public transport paid per month from which the travel product is worth a look. */
export const TRAVEL_WORTH_A_LOOK = 40_00;
/** Salary after tax in a year below which it is a side job or part of a year: wage tax often comes back. */
export const SIDE_JOB_YEAR = 14_000_00;
/** The tax return is open from 1 March and has to be in before 1 May. */
export const TAX_OPENS = '-03-01';
export const TAX_LAST_DAY = '-04-30';
export const TAX_CLOSING_FROM = '-04-17';

export interface ReminderFacts {
  /** The last day student finance came in during the last 200 days, and how often it did. */
  financeLast: Day | null;
  financeCount: number;
  publicTransportPerMonth: number;
  /** Salary in the last calendar year: what came in, in how many months, and whether the bank data covers the whole year. */
  salaryLastYear: number;
  salaryMonthsLastYear: number;
  wholeLastYear: boolean;
  answers: Partial<Record<CheckKind, CheckAnswer>>;
}

/** "March 2026", or "maart 2026" for a Dutch reader. */
const monthOf = (d: Day) => toDate(d).toLocaleDateString(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' });

const base = (kind: CheckKind, f: ReminderFacts) => ({
  kind,
  receivedPerMonth: null,
  maxPerMonth: null,
  answer: f.answers[kind] ?? null,
});

/** Pure: what to say about the student travel product. */
export function studentTravel(f: ReminderFacts, today: Day): CheckItem {
  const item = {
    ...base('student_travel', f),
    name: t('Student travel product'),
    conditions: t('The app sees student finance from DUO on your account; it does not know whether you still study.'),
  };
  const quiet: CheckItem = {
    ...item,
    status: 'not_applicable',
    label: null,
    why: t('The app sees no student finance on your accounts.'),
    url: 'https://duo.nl/particulier/',
    actionLabel: t('See it at DUO ↗'),
    doneLabel: t('It is in order'),
  };
  if (!f.financeLast) return quiet;
  if (f.financeLast < addDays(today, -FINANCE_STOPPED_DAYS))
    // One payment is no student finance that stopped: it takes two to know it came every month.
    return f.financeCount < 2
      ? quiet
      : {
          ...item,
          status: 'possible',
          label: t('Stop it in time'),
          why: t(
            'Your student finance from DUO last came in in {month}. If you stopped studying: the student travel product does not stop by itself. Stop it at a pick-up machine, or DUO fines every half month it stays on your OV-chipkaart.',
            { month: monthOf(f.financeLast) },
          ),
          url: 'https://duo.nl/particulier/studentenreisproduct-stopzetten.jsp',
          actionLabel: t('How to stop it ↗'),
          doneLabel: t('I stopped it'),
        };
  if (f.publicTransportPerMonth < TRAVEL_WORTH_A_LOOK)
    return { ...quiet, why: t('You get student finance and pay little for public transport.') };
  return {
    ...quiet,
    status: 'check',
    why: t(
      'You get student finance and pay about {amount} a month for public transport. With the student travel product you travel free on weekdays or in the weekend, and at a discount the rest of the time: check that it is on your OV-chipkaart and that week or weekend fits when you travel.',
      { amount: money0(f.publicTransportPerMonth) },
    ),
  };
}

/** Pure: what to say about the tax return over last year, while it can be filed. */
export function taxReturn(f: ReminderFacts, today: Day): CheckItem {
  const year = today.slice(0, 4);
  const over = Number(year) - 1;
  const item = {
    ...base('tax_return', f),
    name: t('Tax return {year}', { year: over }),
    conditions: t(
      'The app sees your salary after tax, not what was withheld. The return at the Tax Office is filled in for you; check it and send it.',
    ),
    url: 'https://www.belastingdienst.nl/aangifte',
    actionLabel: t('File at the Tax Office ↗'),
    doneLabel: t('I filed'),
  };
  if (today < year + TAX_OPENS || today > year + TAX_LAST_DAY || f.salaryLastYear <= 0)
    return {
      ...item,
      status: 'not_applicable',
      label: null,
      why:
        f.salaryLastYear > 0
          ? t('The return is filed from 1 March until 1 May.')
          : t('The app sees no salary in {year}.', { year: over }),
    };
  const partOfYear = f.wholeLastYear && f.salaryMonthsLastYear <= 10;
  if (partOfYear || f.salaryLastYear < SIDE_JOB_YEAR)
    return {
      ...item,
      status: 'possible',
      label: t('You may get money back'),
      why: [
        partOfYear
          ? t('You had salary in {months} of the 12 months of {year}.', { months: f.salaryMonthsLastYear, year: over })
          : t('About {amount} of salary came in in {year}.', { amount: money0(f.salaryLastYear), year: over }),
        t(
          'With a side job or part of a year at work, more wage tax is often withheld than you owe, and you only get it back by filing. Before 1 May; without a letter from the Tax Office it can also be done later, up to five years back.',
        ),
      ].join(' '),
    };
  return {
    ...item,
    status: 'check',
    label: t('Open until 1 May'),
    why: t(
      'The return over {year} can be filed from 1 March and has to be in before 1 May when the Tax Office asked you for it. Without a letter you may still file: it can get you money back.',
      { year: over },
    ),
  };
}

/** What the bank data and the user's answers say for the two reminders. */
export async function reminderFacts(c: Pick<Client, 'query'>, userId: string, today: Day): Promise<ReminderFacts> {
  const q = async (sql: string, args: unknown[]) => (await c.query(sql, args)).rows;
  const year = Number(today.slice(0, 4));
  // One after the other: the daily round passes a client that is inside a transaction.
  const finance = await q(
    `SELECT max(t.booking_date)::text AS last, count(*)::int AS n FROM transaction t
     WHERE t.user_id = $1 AND t.amount > 0 AND t.status = 'booked' AND t.booking_date > $2
       AND (t.description ILIKE '%STUDIEFINANCIERING%' OR coalesce(t.counterparty_name, '') ILIKE '%STUDIEFINANCIERING%')`,
    [userId, addDays(today, -200)],
  );
  const travel = await q(
    `SELECT coalesce(sum(t.spent), 0)::float8 AS total, count(DISTINCT date_trunc('month', t.booking_date))::int AS months
     FROM spend_slice t JOIN category k ON k.id = t.category_id
     WHERE t.user_id = $1 AND t.spent > 0 AND NOT t.is_internal_transfer AND t.status = 'booked' AND t.booking_date > $2
       AND k.path <@ 'transport.public'`,
    [userId, addDays(today, -92)],
  );
  const salary = await q(
    `SELECT coalesce(sum(t.amount), 0)::float8 AS total, count(DISTINCT date_trunc('month', t.booking_date))::int AS months
     FROM transaction t JOIN category k ON k.id = t.category_id
     WHERE t.user_id = $1 AND t.amount > 0 AND NOT t.is_internal_transfer AND t.status = 'booked'
       AND k.path <@ 'income.salary' AND t.booking_date >= $2 AND t.booking_date < $3`,
    [userId, `${year - 1}-01-01`, `${year}-01-01`],
  );
  const first = await q(`SELECT min(booking_date)::text AS day FROM transaction WHERE user_id = $1`, [userId]);
  const answers = await q(`SELECT kind, answer FROM allowance_answer WHERE user_id = $1 AND year = $2`, [userId, year]);
  return {
    financeLast: (finance[0]?.last as Day | null) ?? null,
    financeCount: Number(finance[0]?.n ?? 0),
    publicTransportPerMonth: travel[0].months ? Math.round(Number(travel[0].total) / Number(travel[0].months)) : 0,
    salaryLastYear: Math.round(Number(salary[0].total)),
    salaryMonthsLastYear: Number(salary[0].months),
    wholeLastYear: !!first[0]?.day && first[0].day <= `${year - 1}-01-31`,
    answers: Object.fromEntries(answers.map((a) => [a.kind, a.answer])),
  };
}
