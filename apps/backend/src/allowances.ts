/**
 * The allowances check: care allowance, rent allowance and childcare allowance (the Dutch
 * *toeslagen*). Many people who are entitled never apply. The app cannot decide entitlement: that
 * takes the income before tax, the household and the rent contract, which bank data does not carry.
 * What it can see is who pays a health insurance, rent or childcare and gets no allowance for it,
 * roughly what comes in, and what is on the accounts. From that it says per allowance whether it is
 * received, worth checking, or unlikely, and points to the Tax Office's own test calculation.
 *
 * The limits are the official ones of a year (`FIGURES`); add a year when its figures are final.
 */
import { addDays, addMonths, monthStart, type Day } from './dates.js';
import type { Client } from './db.js';
import { msg, t } from './i18n.js';
import { evaluateRules, type RuleInput } from './nudges.js';
import {
  reminderFacts,
  studentTravel,
  taxReturn,
  TAX_CLOSING_FROM,
  TAX_OPENS,
  type CheckAnswer,
  type CheckItem,
  type CheckKind,
  type CheckStatus,
  type ReminderFacts,
} from './reminders.js';
import { ensureRule } from './subscriptions.js';
import { money0 } from './values.js';

export type AllowanceKind = 'care' | 'rent' | 'childcare';
export const ALLOWANCE_KINDS: AllowanceKind[] = ['care', 'rent', 'childcare'];
export type AllowanceStatus = CheckStatus;
export type AllowanceAnswer = CheckAnswer;

/** In cents; `single` and `partner` (together, with an allowance partner). Source: Belastingdienst / Dienst Toeslagen. */
interface Limits {
  single: number;
  partner: number;
}
export interface YearFigures {
  year: number;
  care: { income: Limits; assets: Limits; maxPerMonth: Limits };
  /** Rent allowance has no fixed income limit: it becomes less as the income rises. */
  rent: { assets: Limits };
}
export const FIGURES: YearFigures[] = [
  {
    year: 2026,
    care: {
      income: { single: 40_857_00, partner: 51_142_00 },
      assets: { single: 146_011_00, partner: 184_633_00 },
      maxPerMonth: { single: 129_00, partner: 246_00 },
    },
    rent: { assets: { single: 38_479_00, partner: 76_958_00 } },
  },
];
/** The figures of the day's year, or the latest year known when that year's are not in yet. */
export const figuresFor = (today: Day): YearFigures => {
  const year = Number(today.slice(0, 4));
  return [...FIGURES].reverse().find((f) => f.year <= year) ?? FIGURES[0];
};

/**
 * The limits are on income before tax; the bank shows what comes in after it. What comes in is
 * always less, so an income after tax at or above the limit is surely too high. Around these
 * incomes roughly a fifth to a quarter goes to tax and premiums, and close to the limit the
 * allowance is a few euros: below two thirds of the limit the income before tax is below it with
 * room to spare and the allowance is worth applying for. In between it depends on the payslip.
 */
export const LIKELY_BELOW = 0.65;
/** Rent below this a month is more often a room than a home of one's own; a room gets no rent allowance. */
export const ROOM_RENT = 450_00;
export const OFFICIAL_URL = 'https://www.belastingdienst.nl/toeslagen';

export interface AllowanceFacts {
  /** What came in per year after tax, without the allowances themselves; null without a full month of bank data. */
  incomePerYear: number | null;
  /** What is on the accounts together. */
  assets: number;
  /** The user told the app they live together or are married. */
  partner: boolean;
  paysHealthInsurance: boolean;
  rentPerMonth: number;
  /** The rent is low for a home, or its description says room (kamer): a room gets no rent allowance. */
  rentLooksLikeRoom: boolean;
  paysMortgage: boolean;
  childcarePerMonth: number;
  /** The last amount received per allowance in the last three months. */
  received: Partial<Record<AllowanceKind, number>>;
  /** Money from the Tax Office's allowances that does not say which allowance it is. */
  receivedUnnamed: boolean;
  answers: Partial<Record<AllowanceKind, AllowanceAnswer>>;
}

export type AllowanceItem = CheckItem;
export interface AllowanceCheck {
  year: number;
  partner: boolean;
  incomePerYear: number | null;
  assets: number;
  items: AllowanceItem[];
  /** What is worth a look now: possible or to check, and not answered. */
  open: number;
  url: string;
}

const NAMES: Record<AllowanceKind, string> = {
  care: msg('Care allowance'),
  rent: msg('Rent allowance'),
  childcare: msg('Childcare allowance'),
};
const CONDITIONS: Record<AllowanceKind, string> = {
  care: msg(
    'You are 18 or older and have a Dutch health insurance. Your income before tax and, with a partner, theirs decide the amount.',
  ),
  rent: msg(
    'You are 18 or older and rent a home with its own front door, kitchen and toilet (not a room). Your income before tax, the rent and who lives with you decide the amount.',
  ),
  childcare: msg(
    'You and your partner both work, study or follow a course, and the childcare is registered. Your income and the hours decide the amount.',
  ),
};

/** Pure: what to say per allowance, from what the bank data shows and the figures of the year. */
export function allowanceCheck(f: AllowanceFacts, fig: YearFigures, more: CheckItem[] = []): AllowanceCheck {
  const who = f.partner ? 'partner' : 'single';
  const limit = fig.care.income[who];
  /** Whole sentences, one after the other; an empty one is left out. */
  const say = (...sentences: string[]) => sentences.filter(Boolean).join(' ');
  const unnamed = f.receivedUnnamed
    ? t('You do get money from the Tax Office for an allowance; it does not say which.')
    : '';
  // How the income after tax stands against a limit on the income before tax.
  const income: 'low' | 'between' | 'high' | 'unknown' =
    f.incomePerYear === null
      ? 'unknown'
      : f.incomePerYear >= limit
        ? 'high'
        : f.incomePerYear < limit * LIKELY_BELOW
          ? 'low'
          : 'between';
  const item = (kind: AllowanceKind, status: AllowanceStatus, why: string): AllowanceItem => {
    const got = f.received[kind];
    const received = got !== undefined;
    return {
      kind,
      name: t(NAMES[kind]),
      status: received ? 'received' : status,
      label: null,
      why: received ? t('You get {amount} a month.', { amount: money0(got) }) : why,
      receivedPerMonth: received ? got : null,
      maxPerMonth: kind === 'care' ? fig.care.maxPerMonth[who] : null,
      conditions: t(CONDITIONS[kind]),
      url: OFFICIAL_URL,
      actionLabel: t('Do the test calculation ↗'),
      doneLabel: t('I applied'),
      answer: f.answers[kind] ?? null,
    };
  };
  // With money from the Tax Office that names no allowance, nothing is called possible: it may be this one.
  const soft = (s: AllowanceStatus): AllowanceStatus => (f.receivedUnnamed && s === 'possible' ? 'check' : s);
  const about = (n: number) => money0(Math.round(n / 100_00) * 100_00);

  const care = (): AllowanceItem => {
    if (!f.paysHealthInsurance)
      return item('care', 'not_applicable', t('The app sees no health insurance premium on your accounts.'));
    if (f.assets > fig.care.assets[who])
      return item(
        'care',
        'unlikely',
        t('There is {assets} on your accounts; above {limit} on 1 January there is no care allowance.', {
          assets: about(f.assets),
          limit: money0(fig.care.assets[who]),
        }),
      );
    const max = money0(fig.care.maxPerMonth[who]);
    // The limit as it is said: on the income before tax, of the two together with a partner.
    const before = f.partner
      ? t('{amount} before tax together', { amount: money0(limit) })
      : t('{amount} before tax', { amount: money0(limit) });
    const pays = t('You pay a health insurance and get no care allowance.');
    if (income === 'high')
      return item(
        'care',
        'unlikely',
        t('About {income} a year comes in after tax; the limit is {limit}.', {
          income: about(f.incomePerYear!),
          limit: before,
        }),
      );
    if (income === 'low')
      return item(
        'care',
        soft('possible'),
        say(
          pays,
          t(
            'About {income} a year comes in after tax, well below the limit of {limit}: it can be up to {max} a month.',
            {
              income: about(f.incomePerYear!),
              limit: before,
              max,
            },
          ),
          unnamed,
        ),
      );
    return item(
      'care',
      'check',
      say(
        pays,
        income === 'unknown'
          ? t('With an income up to {limit} it can be up to {max} a month.', { limit: before, max })
          : t('About {income} a year comes in after tax; whether that is below {limit} is on your payslip.', {
              income: about(f.incomePerYear!),
              limit: before,
            }),
        unnamed,
      ),
    );
  };

  const rent = (): AllowanceItem => {
    if (f.paysMortgage && !f.rentPerMonth) return item('rent', 'not_applicable', t('You pay a mortgage, not rent.'));
    if (!f.rentPerMonth) return item('rent', 'not_applicable', t('The app sees no rent on your accounts.'));
    if (f.assets > fig.rent.assets[who])
      return item(
        'rent',
        'unlikely',
        t('There is {assets} on your accounts; above {limit} on 1 January there is no rent allowance.', {
          assets: about(f.assets),
          limit: money0(fig.rent.assets[who]),
        }),
      );
    const pays = t('You pay about {rent} rent a month and get no rent allowance.', { rent: money0(f.rentPerMonth) });
    if (income === 'high')
      return item(
        'rent',
        'unlikely',
        say(
          pays,
          t('With about {income} a year coming in after tax, little or nothing is left of it.', {
            income: about(f.incomePerYear!),
          }),
        ),
      );
    if (f.rentLooksLikeRoom)
      return item(
        'rent',
        'check',
        say(
          pays,
          t(
            'It looks like the rent of a room, and a room gets no rent allowance; a home with its own front door, kitchen and toilet does.',
          ),
          unnamed,
        ),
      );
    return item(
      'rent',
      soft(income === 'low' ? 'possible' : 'check'),
      say(
        pays,
        income === 'low'
          ? t(
              'It becomes less as your income rises, without a fixed limit; with about {income} a year after tax it is worth working out.',
              { income: about(f.incomePerYear!) },
            )
          : t('It becomes less as your income rises, without a fixed limit.'),
        unnamed,
      ),
    );
  };

  const childcare = (): AllowanceItem => {
    if (!f.childcarePerMonth)
      return item('childcare', 'not_applicable', t('The app sees no childcare on your accounts.'));
    return item(
      'childcare',
      soft('possible'),
      say(
        t(
          'You pay about {amount} a month for childcare and get no childcare allowance. It pays back part of it at every income, more at a lower one.',
          { amount: money0(f.childcarePerMonth) },
        ),
        unnamed,
      ),
    );
  };

  const items = [care(), rent(), childcare(), ...more];
  return {
    year: fig.year,
    partner: f.partner,
    incomePerYear: f.incomePerYear,
    assets: f.assets,
    items,
    open: items.filter((i) => (i.status === 'possible' || i.status === 'check') && !i.answer).length,
    url: OFFICIAL_URL,
  };
}

const WORDS: Record<AllowanceKind, string> = {
  care: 'ZORGTOESLAG',
  rent: 'HUURTOESLAG',
  childcare: 'KINDEROPVANGTOESLAG',
};

/** What the bank data and the user's answers say, for the check of today. */
export async function allowanceFacts(c: Pick<Client, 'query'>, userId: string, today: Day): Promise<AllowanceFacts> {
  const since = addDays(today, -92);
  const thisMonth = monthStart(today);
  const q = async (sql: string, args: unknown[]) => (await c.query(sql, args)).rows;
  // One after the other: the daily round passes a client that is inside a transaction.
  const paid = await q(
    `SELECT k.path::text AS path, sum(t.spent)::float8 AS total,
              count(DISTINCT date_trunc('month', t.booking_date))::int AS months,
              bool_or(t.description ILIKE '%KAMER%' OR coalesce(t.counterparty_name, '') ILIKE '%KAMER%') AS room
       FROM spend_slice t JOIN category k ON k.id = t.category_id
       WHERE t.user_id = $1 AND t.spent > 0 AND NOT t.is_internal_transfer AND t.status = 'booked' AND t.booking_date > $2
         AND k.path <@ ARRAY['living.health.insurance','living.housing.rent','living.housing.mortgage','living.children.childcare']::ltree[]
       GROUP BY 1`,
    [userId, since],
  );
  const got = await q(
    `SELECT upper(t.description) AS text, t.amount::float8 AS amount
       FROM transaction t WHERE t.user_id = $1 AND t.amount > 0 AND t.status = 'booked' AND t.booking_date > $2
         AND (t.description ILIKE '%TOESLAG%' OR t.counterparty_name ILIKE '%TOESLAGEN%')
       ORDER BY t.booking_date`,
    [userId, since],
  );
  const income = await q(
    `SELECT date_trunc('month', t.booking_date)::date::text AS month, sum(t.amount)::float8 AS income
       FROM transaction t JOIN account a ON a.id = t.account_id AND a.in_free_to_spend JOIN category k ON k.id = t.category_id
       WHERE t.user_id = $1 AND t.amount > 0 AND NOT t.is_internal_transfer AND k.kind = 'income' AND t.booking_date >= $2 AND t.booking_date < $3
         AND NOT (t.description ILIKE '%TOESLAG%' OR coalesce(t.counterparty_name, '') ILIKE '%TOESLAGEN%')
       GROUP BY 1`,
    [userId, addMonths(thisMonth, -6), thisMonth],
  );
  const first = await q(
    `SELECT min(t.booking_date)::text AS day FROM transaction t JOIN account a ON a.id = t.account_id AND a.in_free_to_spend WHERE t.user_id = $1`,
    [userId],
  );
  const accounts = await q(
    `SELECT coalesce(sum(greatest(balance, 0)), 0)::float8 AS total FROM account WHERE user_id = $1`,
    [userId],
  );
  const partner = await q(
    `SELECT 1 FROM life_event WHERE user_id = $1 AND state = 'confirmed' AND kind IN ('living_together','wedding') AND happened_on <= $2 LIMIT 1`,
    [userId, today],
  );
  // An answer is for the calendar year, also while the limits of the year before are still shown.
  const answers = await q(`SELECT kind, answer FROM allowance_answer WHERE user_id = $1 AND year = $2`, [
    userId,
    Number(today.slice(0, 4)),
  ]);
  /** Per month it was paid in: the window of three months can hold two or four payments. */
  const perMonth = (path: string) => {
    const rows = paid.filter((p) => String(p.path).startsWith(path));
    const months = Math.max(0, ...rows.map((p) => Number(p.months)));
    return months ? Math.round(rows.reduce((s, p) => s + Number(p.total), 0) / months) : 0;
  };
  const received: AllowanceFacts['received'] = {};
  let receivedUnnamed = false;
  for (const g of got) {
    const kind = ALLOWANCE_KINDS.find((k) => String(g.text).includes(WORDS[k]));
    if (kind) received[kind] = Math.round(g.amount);
    else receivedUnnamed = true;
  }
  // Full months with bank data, as for the income rhythm: a month before the data starts is no month without income.
  const start = first[0]?.day as Day | null;
  const months: number[] = [];
  for (let k = 6; k >= 1 && start; k--) {
    const month = addMonths(thisMonth, -k);
    if (month >= start) months.push(Number(income.find((r) => r.month === month)?.income ?? 0));
  }
  const rent = perMonth('living.housing.rent');
  return {
    incomePerYear: months.length ? Math.round((months.reduce((a, b) => a + b, 0) / months.length) * 12) : null,
    assets: Math.round(Number(accounts[0].total)),
    partner: partner.length > 0,
    paysHealthInsurance: perMonth('living.health.insurance') > 0,
    rentPerMonth: rent,
    rentLooksLikeRoom:
      rent > 0 && (rent < ROOM_RENT || paid.some((p) => String(p.path).startsWith('living.housing.rent') && p.room)),
    paysMortgage: perMonth('living.housing.mortgage') > 0,
    childcarePerMonth: perMonth('living.children.childcare'),
    received,
    receivedUnnamed,
    answers: Object.fromEntries(answers.map((a) => [a.kind, a.answer])),
  };
}

/** The whole check: the three allowances, the student travel product and the tax return. */
export async function allowances(c: Pick<Client, 'query'>, userId: string, today: Day) {
  const r = await reminderFacts(c, userId, today);
  return { check: allowanceCheck(await allowanceFacts(c, userId, today), figuresFor(today), reminders(r, today)), r };
}
const reminders = (r: ReminderFacts, today: Day) => [studentTravel(r, today), taxReturn(r, today)];

/** Keeps what the user said about a line of the check for this year, or forgets it with null. */
export async function answerAllowance(
  c: Pick<Client, 'query'>,
  userId: string,
  today: Day,
  kind: CheckKind,
  answer: AllowanceAnswer | null,
) {
  const year = Number(today.slice(0, 4));
  if (answer === null)
    await c.query(`DELETE FROM allowance_answer WHERE user_id = $1 AND kind = $2 AND year = $3`, [userId, kind, year]);
  else
    await c.query(
      `INSERT INTO allowance_answer (user_id, kind, year, answer) VALUES ($1,$2,$3,$4)
       ON CONFLICT (user_id, kind, year) DO UPDATE SET answer = EXCLUDED.answer, answered_at = now()`,
      [userId, kind, year, answer],
    );
}

export const ALLOWANCE_RULE: RuleInput = {
  name: 'An allowance you may be missing',
  trigger: { type: 'event', event: 'allowance_possible' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: msg('You may be missing out on {{name}} 💶'),
    body: msg(
      '{{why_text}} The app cannot see everything it depends on: the test calculation of the Tax Office tells you in a few minutes.',
    ),
  },
};

export const STUDENT_TRAVEL_RULE: RuleInput = {
  name: 'Student finance stopped: stop the travel product',
  trigger: { type: 'event', event: 'student_travel_stop' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: { title: msg('Stopped studying? Stop your student travel product 🚆'), body: '{{why_text}}' },
};
export const TAX_RETURN_RULE: RuleInput = {
  name: 'The tax return can be filed',
  trigger: { type: 'event', event: 'tax_return_due' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: { title: '{{name}}: {{headline_text}}', body: '{{why_text}}' },
};

/**
 * Once a year per allowance, while it looks possible and the user said nothing about it. Only for
 * `possible`: an allowance that is merely worth checking stays on Home without a nudge. The travel
 * product gets one nudge when the student finance has stopped; the tax return one when the period
 * opens and one two weeks before it closes, until the user says it is filed.
 */
export async function nudgeAllowances(c: Client, userId: string, today: Day) {
  const { check, r } = await allowances(c, userId, today);
  const year = today.slice(0, 4);
  const open = (kind: CheckKind) => check.items.find((i) => i.kind === kind && !i.answer);
  let sent = 0;
  const subjects = check.items
    .filter((i) => i.status === 'possible' && !i.answer && (ALLOWANCE_KINDS as CheckKind[]).includes(i.kind))
    .map((i) => ({
      id: userId,
      name: i.name.toLowerCase(),
      amount: i.maxPerMonth ?? 0,
      date: `${year}-01-01` as Day,
      key: `allowance-${i.kind}`,
      vars: { why_text: i.why },
    }));
  if (subjects.length) {
    await ensureRule(c, userId, 'allowance_possible', ALLOWANCE_RULE);
    sent += await evaluateRules(c, userId, today, 'allowance_possible', subjects);
  }
  const travel = open('student_travel');
  if (travel?.status === 'possible' && r.financeLast) {
    await ensureRule(c, userId, 'student_travel_stop', STUDENT_TRAVEL_RULE);
    // Once for each time the student finance stops: the month it last came in is the key.
    sent += await evaluateRules(c, userId, today, 'student_travel_stop', [
      {
        id: userId,
        name: travel.name,
        amount: 0,
        date: monthStart(r.financeLast),
        key: 'student-travel-stop',
        vars: { why_text: travel.why },
      },
    ]);
  }
  const tax = open('tax_return');
  if (tax && tax.status !== 'not_applicable') {
    const closing = today >= year + TAX_CLOSING_FROM;
    await ensureRule(c, userId, 'tax_return_due', TAX_RETURN_RULE);
    sent += await evaluateRules(c, userId, today, 'tax_return_due', [
      {
        id: userId,
        name: tax.name,
        amount: 0,
        date: (year + (closing ? TAX_CLOSING_FROM : TAX_OPENS)) as Day,
        key: closing ? 'tax-return-closing' : 'tax-return-open',
        vars: {
          headline_text: closing ? t('two weeks left, until 1 May') : t('you can file it now, until 1 May'),
          why_text: tax.why,
        },
      },
    ]);
  }
  return sent;
}
