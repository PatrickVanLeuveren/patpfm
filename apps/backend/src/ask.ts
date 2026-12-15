/**
 * Ask: a question in plain words, answered from the user's own figures. Nothing leaves the app
 * and no language model reads along: `understand` recognises a set of everyday questions by
 * their words (what was spent on what and when, what came in, free to spend, whether something
 * fits, balances, what is coming, fixed costs, goals, what a term means), and whatever it does
 * not recognise becomes a search in the transactions. Questions are not stored.
 */
import { AFFORD_DAYS, afford } from './afford.js';
import { addDays, addMonths, diffDays, monthStart, toDate, type Day } from './dates.js';
import type { Client } from './db.js';
import { SERIES } from './explain.js';
import type { FreeToSpend } from './recompute-types.js';
import { allCategories, type Category } from './reference.js';
import { money, money0 } from './values.js';

type Db = Pick<Client, 'query'>;

export interface Span {
  label: string;
  from: Day;
  to: Day;
}
export type Intent =
  | { kind: 'explain'; topic: string }
  | { kind: 'afford'; amount: number }
  | { kind: 'free' }
  | { kind: 'balance'; savings: boolean }
  | { kind: 'upcoming'; income: boolean; about: string }
  | { kind: 'fixed' }
  | { kind: 'goals' }
  | { kind: 'income'; span: Span }
  | { kind: 'biggest'; span: Span }
  | { kind: 'spent'; span: Span; categoryId: string | null; about: string }
  | { kind: 'search'; about: string; span: Span | null }
  | { kind: 'unknown' };

export interface AskAnswer {
  question: string;
  /** False when the question was not recognised and nothing was found for its words. */
  understood: boolean;
  text: string;
  facts: { label: string; value: string }[];
  links: { label: string; href: string }[];
  /** Other questions to try. */
  more: string[];
}

export const EXAMPLES = [
  'What did I spend on groceries last month?',
  'How much can I still spend?',
  'Can I afford €200?',
  'What is coming up?',
  'What are my fixed costs?',
  'What is a direct debit?',
];

/** What a term means, in a few sentences. `words` are how a question names it. */
export const GLOSSARY: { topic: string; words: string[]; text: string; link?: { label: string; href: string } }[] = [
  {
    topic: 'free to spend',
    words: ['free to spend', 'left to spend'],
    text: 'Free to spend is what you can spend until your next income without touching anything that is already spoken for. It starts from your balance, adds the income still expected, and takes off the payments still to come, what you set aside for goals and yearly bills, and your safety buffer.',
    link: { label: 'See how yours adds up', href: '#home' },
  },
  {
    topic: 'a direct debit',
    words: ['direct debit', 'direct debits', 'incasso'],
    text: 'A direct debit is a payment a company takes from your account itself, because you gave it permission once: rent, energy, a subscription. You do not have to do anything, but the money has to be there on the day. If one was taken wrongly, your bank can pay it back within eight weeks.',
    link: { label: 'See your recurring payments', href: '#recurring' },
  },
  {
    topic: 'a buffer',
    words: ['buffer', 'safety buffer', 'emergency fund'],
    text: 'A buffer is money you keep aside for what you cannot plan: a broken phone, a bill that is higher than expected, a month with less income. The app keeps your safety buffer out of free to spend, so you do not spend it by accident. A common aim is to work towards three months of fixed costs.',
    link: { label: 'Set your buffer', href: '#preferences' },
  },
  {
    topic: 'the financial month',
    words: ['financial month', 'money month'],
    text: 'Your financial month runs from one income to the next, for example from the 24th to the 23rd, instead of from the 1st. Budgets and free to spend follow it, because that is how your money really comes and goes. The app finds the day from your income; you can also set it yourself.',
    link: { label: 'See or change it', href: '#preferences' },
  },
  {
    topic: 'fixed costs',
    words: ['fixed costs', 'fixed cost', 'recurring payment', 'recurring payments'],
    text: 'Fixed costs are the payments that come back by themselves: rent, energy, insurance, phone, subscriptions. The app recognises them from your transactions as recurring patterns and counts them in before they are paid, so free to spend already knows about them.',
    link: { label: 'See yours', href: '#recurring' },
  },
  {
    topic: 'interest on a debt',
    words: [
      'interest on debt',
      'interest on a debt',
      'interest on a loan',
      'interest on my loan',
      'debt interest',
      'interest',
    ],
    text: 'Interest is what borrowing costs: a percentage a year of what you still owe. Of each monthly payment a part is interest and the rest pays off the debt, so the longer a debt runs, the more it costs in all. Paying off extra on the debt with the highest rate saves the most.',
    link: { label: 'See your loans', href: '#recurring' },
  },
  {
    topic: 'setting aside for yearly bills',
    words: ['set aside', 'setting aside', 'yearly bills', 'bill smoothing', 'smooth'],
    text: 'Bills that come once a year or a quarter, such as insurance or a tax, can be spread over the months: you put a fixed amount aside each month, and the money is there when the bill comes. The app keeps that amount out of free to spend.',
    link: { label: 'Switch it on under Goals', href: '#goals' },
  },
  {
    topic: 'an overdraft',
    words: ['overdraft', 'being in the red', 'in the red'],
    text: 'An overdraft is a balance below zero: you spend money of the bank. It is a loan with a high interest rate, charged for each day you are below zero. The outlook warns you ahead when a payment will not fit, so you can move money in time.',
    link: { label: 'See your outlook', href: '#outlook' },
  },
];

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
/** Other words people use for a category. */
const ALSO: Record<string, string> = {
  food: 'living.groceries',
  supermarket: 'living.groceries',
  supermarkets: 'living.groceries',
  restaurants: 'leisure.eating_out',
  restaurant: 'leisure.eating_out',
  takeaway: 'leisure.eating_out',
  'dining out': 'leisure.eating_out',
  clothes: 'shopping.clothing',
  holiday: 'leisure.holidays',
  vacation: 'leisure.holidays',
  travel: 'leisure.holidays',
  sport: 'leisure.hobbies',
  gym: 'leisure.hobbies',
  doctor: 'living.health',
  pharmacy: 'living.health',
  train: 'transport.public',
  bus: 'transport.public',
  drinks: 'leisure.going_out',
  bars: 'leisure.going_out',
  tax: 'finance.taxes',
};
/** Words that say nothing about what is searched for. */
const NOISE = new Set(
  'a an the i me my mine did do does have has had is are was were be been am what whats which how much many often when where who can could would should will it its this that these those of on at to from for in with by and or so far than then there here spend spent spending pay paid paying payments payment cost costs costed buy bought go went gone get got money euro euros eur total all any still now about per up out show find search list tell give please transactions transaction ever each every time times'.split(
    ' ',
  ),
);

const UPCOMING_WORDS = new Set(
  'when due coming upcoming next expected bill bills salary wage wages income payday come paid'.split(' '),
);

const tidy = (q: string) =>
  ` ${q
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']s\b/g, 's')
    .replace(/[^a-z0-9€.,\s-]/g, ' ')
    .replace(/[.,](?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `;

const monthLabel = (first: Day) =>
  toDate(first).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthOf = (first: Day, today: Day): Span => {
  const end = addDays(addMonths(first, 1), -1);
  return { label: `in ${monthLabel(first)}`, from: first, to: end < today ? end : today };
};

/** The days a question is about, and the question without the words that said so. Null when it names none. */
export function spanOf(text: string, today: Day): { span: Span; rest: string } | null {
  const year = Number(today.slice(0, 4));
  const monday = addDays(today, -((toDate(today).getUTCDay() + 6) % 7));
  const first = monthStart(today);
  const take = (re: RegExp, span: (m: RegExpMatchArray) => Span | null) => {
    const m = text.match(re);
    const s = m && span(m);
    return s ? { span: s, rest: text.replace(re, ' ') } : null;
  };
  return (
    take(/ (?:so far )?today /, () => ({ label: 'today', from: today, to: today })) ??
    take(/ yesterday /, () => ({ label: 'yesterday', from: addDays(today, -1), to: addDays(today, -1) })) ??
    take(/ (?:in |over |during )?(?:the )?(?:last|past) (\d{1,3}) (day|week|month)s? /, (m) => {
      const n = Number(m[1]);
      if (!n) return null;
      const from =
        m[2] === 'month' ? addDays(addMonths(today, -n), 1) : addDays(today, -n * (m[2] === 'week' ? 7 : 1) + 1);
      return { label: `in the last ${n} ${m[2]}${n === 1 ? '' : 's'}`, from, to: today };
    }) ??
    take(/ (?:so far )?this week /, () => ({ label: 'this week', from: monday, to: today })) ??
    take(/ last week /, () => ({ label: 'last week', from: addDays(monday, -7), to: addDays(monday, -1) })) ??
    take(/ (?:so far )?this month /, () => ({ label: 'this month', from: first, to: today })) ??
    take(/ (?:last|previous) month /, () => ({ ...monthOf(addMonths(first, -1), today), label: 'last month' })) ??
    take(/ (?:so far )?this year /, () => ({ label: 'this year', from: `${year}-01-01`, to: today })) ??
    take(/ (?:last|previous) year /, () => ({
      label: 'last year',
      from: `${year - 1}-01-01`,
      to: `${year - 1}-12-31`,
    })) ??
    take(new RegExp(` (?:in |during |for )?(${MONTHS.join('|')})(?: (20\\d\\d))? `), (m) => {
      const month = String(MONTHS.indexOf(m[1]) + 1).padStart(2, '0');
      // Without a year: the last time that month was, this year's when it has started.
      const y = m[2] ? Number(m[2]) : `${year}-${month}-01` <= today ? year : year - 1;
      const from = `${y}-${month}-01`;
      return from <= today ? monthOf(from, today) : null;
    }) ??
    take(/ (?:in |during |for )?(20\d\d) /, (m) => {
      const y = Number(m[1]);
      if (y > year) return null;
      return { label: `in ${y}`, from: `${y}-01-01`, to: y === year ? today : `${y}-12-31` };
    })
  );
}

/** An amount of money in the text, in cents: €200, 200 euro, 1.250,50. */
export function amountOf(text: string): number | null {
  const m = text.match(/(?:€ ?|\s)(\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,](\d{1,2}))?(?= |$)/);
  if (!m) return null;
  const cents = Math.round(Number(m[1].replace(/[.,]/g, '')) * 100 + Number((m[2] ?? '0').padEnd(2, '0')));
  return cents > 0 && cents <= 1_000_000_00 ? cents : null;
}

type Named = Pick<Category, 'id' | 'path' | 'name' | 'kind'>;

/** The category a question names: the longest name that is in it, or another word for one. */
function categoryIn(text: string, categories: Named[]): { category: Named; rest: string } | null {
  const names: [string, Named][] = [];
  for (const k of categories) {
    if (k.kind !== 'expense' || k.path.startsWith('other')) continue;
    const name = tidy(k.name).trim();
    names.push([name, k]);
    if (name.endsWith('s')) names.push([name.slice(0, -1), k]);
  }
  for (const [word, path] of Object.entries(ALSO)) {
    const k = categories.find((c) => c.path === path);
    if (k) names.push([word, k]);
  }
  names.sort((a, b) => b[0].length - a[0].length);
  for (const [name, category] of names)
    if (text.includes(` ${name} `)) return { category, rest: text.replace(` ${name} `, ' ') };
  return null;
}

const wordsOf = (text: string) =>
  text
    .replace(/[€.,]/g, ' ')
    .split(' ')
    .filter((w) => w.length > 1 && !NOISE.has(w) && !/^\d+$/.test(w))
    .join(' ');

/** What a question asks. Pure: the words, today and the categories there are. */
export function understand(question: string, today: Day, categories: Named[]): Intent {
  const text = tidy(question);
  if (!text.trim()) return { kind: 'unknown' };
  const has = (re: RegExp) => re.test(text);

  // What a term means: asked as a meaning, and not about the user's own ("what is my buffer").
  if (has(/^ (what is|what are|whats|what does|explain|how does|how do|why|meaning of|define) /) && !has(/ (my|i) /)) {
    const hit = GLOSSARY.flatMap((g) => g.words.map((w) => [w, g.topic] as const))
      .sort((a, b) => b[0].length - a[0].length)
      .find(([w]) => text.includes(` ${w} `) || text.includes(` ${w}s `));
    if (hit) return { kind: 'explain', topic: hit[1] };
  }
  if (has(/ afford | can i (buy|pay|spend) .*\d| is there room for /)) {
    const amount = amountOf(text);
    return amount ? { kind: 'afford', amount } : { kind: 'free' };
  }
  if (
    has(
      / my (safety )?buffer | free to spend | left to spend | (can|may) i (still )?spend | (do i have|have i|is|is there|have i got) (still )?(anything |something |much )?left | how much .* left /,
    )
  )
    return { kind: 'free' };
  if (
    has(
      / balance| how much (money )?(do i have|have i|is)( got)?( in| on| saved| now|$| )| (in|on) my (savings|account)| my savings | saved up /,
    )
  )
    return { kind: 'balance', savings: has(/ sav(ings|ed) /) };

  const when = spanOf(text, today);
  const rest = when?.rest ?? text;
  if (
    !when &&
    has(
      / when | due | coming up | upcoming | next (bill|payment|salary|income|rent)| expected | still to (come|pay) | bills? this /,
    )
  ) {
    const income =
      has(/ (salary|wage|wages|income|payday|paid|get paid|come in|coming in) /) && !has(/ (bill|rent|pay for) /);
    return {
      kind: 'upcoming',
      income,
      about: wordsOf(text)
        .split(' ')
        .filter((w) => !UPCOMING_WORDS.has(w))
        .join(' '),
    };
  }
  if (has(/ subscriptions? | fixed costs? | recurring | direct debits | monthly (costs|bills|payments) /) && !when)
    return { kind: 'fixed' };
  if (has(/ goals? | saving for | savings? targets? /)) return { kind: 'goals' };

  const span: Span = when?.span ?? { label: 'this month', from: monthStart(today), to: today };
  if (has(/ income | came in | come in | earn(ed)? | salary | wages? | receive(d)? | got paid /))
    return { kind: 'income', span };
  if (has(/ (biggest|largest|most expensive|highest) /)) return { kind: 'biggest', span };

  const named = categoryIn(rest, categories);
  const about = wordsOf(named ? '' : rest);
  if (named || has(/ spen[dt]| pa(y|id) | cost| how much | how often | what did | bought | buy /)) {
    if (named) return { kind: 'spent', span, categoryId: named.category.id, about: '' };
    return { kind: 'spent', span, categoryId: null, about };
  }
  return about ? { kind: 'search', about, span: when?.span ?? null } : { kind: 'unknown' };
}

// ── The answers ──────────────────────────────────────────────────────────────

/** Who a transaction was with: the merchant when it is known, else the name the bank gave. */
const WHO = `coalesce(nullif(m.display_name, 'Unknown'), nullif(t.counterparty_name, ''), nullif(t.description, ''), 'Unknown')`;
const SPENT = `s.spent > 0 AND NOT s.is_internal_transfer AND s.status <> 'reversed'`;
const like = (about: string) => `%${about.replace(/[%_\\]/g, '\\$&').replace(/ /g, '%')}%`;
const dayName = (d: Day) =>
  toDate(d).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const times = (n: number, what = 'payment') => `${n} ${what}${n === 1 ? '' : 's'}`;
const range = (s: Span) => `from=${s.from}&to=${s.to}`;
/** The days to compare a span with: the month, the same stretch of the year or the same number of days before. Null for other long spans. */
export const earlier = (s: Span): Span | null => {
  const days = diffDays(s.to, s.from) + 1;
  if (s.from.endsWith('-01-01') && days > 31)
    return { label: 'the same days the year before', from: addMonths(s.from, -12), to: addMonths(s.to, -12) };
  if (s.from.endsWith('-01') && days <= 31) {
    const to = addMonths(s.to, -1);
    return { label: 'the month before', from: addMonths(s.from, -1), to: to < s.from ? to : addDays(s.from, -1) };
  }
  if (days > 62) return null;
  return {
    label: days === 1 ? 'the day before' : days === 7 ? 'the week before' : `the ${days} days before`,
    from: addDays(s.from, -days),
    to: addDays(s.from, -1),
  };
};

type Reply = Omit<AskAnswer, 'question'>;
const reply = (text: string, o: Partial<Reply> = {}): Reply => ({
  understood: true,
  text,
  facts: [],
  links: [],
  more: [],
  ...o,
});

async function spent(c: Db, userId: string, i: Extract<Intent, { kind: 'spent' }>): Promise<Reply> {
  const category = i.categoryId ? allCategories().find((k) => k.id === i.categoryId) : undefined;
  const sum = async (s: Span) => {
    const args: unknown[] = [userId, s.from, s.to];
    let where = '';
    if (category) {
      args.push(
        allCategories()
          .filter((k) => k.path === category.path || k.path.startsWith(`${category.path}.`))
          .map((k) => k.id),
      );
      where = ` AND s.category_id = ANY($4)`;
    } else if (i.about) {
      args.push(like(i.about));
      where = ` AND (s.description ILIKE $4 OR coalesce(s.counterparty_name, '') ILIKE $4)`;
    }
    return (
      await c.query<{ spent: number; n: number }>(
        `SELECT coalesce(sum(s.spent), 0)::bigint AS spent, count(DISTINCT s.transaction_id)::int AS n
           FROM spend_slice s WHERE s.user_id = $1 AND s.booking_date BETWEEN $2 AND $3 AND ${SPENT}${where}`,
        args,
      )
    ).rows[0];
  };
  const now = await sum(i.span);
  const on = category ? ` on ${category.name.toLowerCase()}` : i.about ? ` at “${i.about}”` : '';
  const href = `#transactions?${category ? `category=${category.id}&` : i.about ? `q=${encodeURIComponent(i.about)}&` : ''}${range(i.span)}${category || i.about ? '' : '&direction=out'}`;
  if (!now.n)
    return reply(`You spent nothing${on} ${i.span.label}${i.about ? ': I found no payments with those words' : ''}.`, {
      links: i.about
        ? [{ label: 'Search all your transactions', href: `#transactions?q=${encodeURIComponent(i.about)}` }]
        : [],
      more: [
        category ? `What did I spend on ${category.name.toLowerCase()} this year?` : 'What did I spend this year?',
      ],
    });
  const b = earlier(i.span);
  const then = b && (await sum(b));
  const facts = [
    { label: 'Payments', value: String(now.n) },
    { label: 'On average', value: money(Math.round(now.spent / now.n)) },
    ...(b && then ? [{ label: b.label.replace(/^the /, 'The '), value: money(then.spent) }] : []),
  ];
  const diff = now.spent - (then?.spent ?? 0);
  const compare =
    !b || !then || then.spent === 0
      ? ''
      : Math.abs(diff) < Math.max(100, then.spent * 0.02)
        ? ` About the same as ${b.label}.`
        : ` That is ${money0(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than ${b.label}.`;
  return reply(`You spent ${money(now.spent)}${on} ${i.span.label}, in ${times(now.n)}.${compare}`, {
    facts,
    links: [{ label: 'See these payments', href }],
    more: category
      ? [`What did I spend on ${category.name.toLowerCase()} this year?`]
      : ['What was my biggest payment this month?'],
  });
}

async function income(c: Db, userId: string, span: Span): Promise<Reply> {
  const { rows } = await c.query<{ name: string; amount: number }>(
    `SELECT ${WHO} AS name, sum(t.amount)::bigint AS amount FROM transaction t LEFT JOIN merchant m ON m.id = t.merchant_id
      WHERE t.user_id = $1 AND t.booking_date BETWEEN $2 AND $3 AND t.amount > 0 AND NOT t.is_internal_transfer AND t.status <> 'reversed'
      GROUP BY 1 ORDER BY 2 DESC`,
    [userId, span.from, span.to],
  );
  const total = rows.reduce((a, r) => a + r.amount, 0);
  if (!rows.length) return reply(`Nothing came in ${span.label}.`, { more: ['When is my salary due?'] });
  return reply(
    `${money(total)} came in ${span.label}${rows.length > 1 ? `, most of it from ${rows[0].name}` : `, from ${rows[0].name}`}.`,
    {
      facts: rows.slice(0, 4).map((r) => ({ label: r.name, value: money(r.amount) })),
      links: [{ label: 'See what came in', href: `#transactions?direction=in&${range(span)}` }],
      more: ['When is my salary due?'],
    },
  );
}

async function biggest(c: Db, userId: string, span: Span): Promise<Reply> {
  const { rows } = await c.query<{ id: string; name: string; day: Day; amount: number }>(
    `SELECT t.id, ${WHO} AS name, t.booking_date AS day,
            (-t.amount - t.shared_out)::bigint AS amount FROM transaction t LEFT JOIN merchant m ON m.id = t.merchant_id
      WHERE t.user_id = $1 AND t.booking_date BETWEEN $2 AND $3 AND t.amount < 0 AND NOT t.is_internal_transfer AND t.status <> 'reversed'
      ORDER BY 4 DESC, t.booking_date, t.id LIMIT 3`,
    [userId, span.from, span.to],
  );
  if (!rows.length) return reply(`You paid nothing ${span.label}.`);
  return reply(
    `Your largest payment ${span.label} was ${money(rows[0].amount)} to ${rows[0].name}, on ${dayName(rows[0].day)}.`,
    {
      facts: rows.slice(1).map((r) => ({ label: `Then: ${r.name}`, value: money(r.amount) })),
      links: [{ label: 'Open the payment', href: `#transactions/${rows[0].id}` }],
    },
  );
}

function free(fts: FreeToSpend | null): Reply {
  if (!fts)
    return reply('I cannot say yet: free to spend is worked out once your accounts have transactions.', {
      understood: true,
    });
  const b = fts.breakdown;
  const until = `until ${dayName(fts.periodEnd)}`;
  return reply(
    fts.amount > 0
      ? `You can still spend ${money(fts.amount)} ${until}: about ${money(fts.perDay)} a day for ${fts.daysLeft} ${fts.daysLeft === 1 ? 'day' : 'days'}.`
      : `There is nothing free to spend ${until}: you are ${money(-fts.amount)} short of what is already spoken for.`,
    {
      facts: [
        { label: 'On your accounts', value: money(b.balance) },
        { label: 'Income still expected', value: money(b.expectedIncome) },
        { label: 'Payments still to come', value: money(b.expectedPayments) },
        { label: 'Kept as buffer', value: money(b.buffer) },
      ],
      links: [{ label: 'See how it adds up', href: '#home' }],
      more: ['Can I afford €100?', 'What is coming up?'],
    },
  );
}

async function fits(c: Db, userId: string, today: Day, amount: number, fts: FreeToSpend | null): Promise<Reply> {
  const a = await afford(c, userId, today, { amount, on: today }, fts);
  const low = `your balance would be lowest on ${dayName(a.lowest.date)}, at ${money(a.lowest.balance)}`;
  const text =
    a.verdict === 'yes'
      ? `Yes, ${money(amount)} fits today: ${low}, above your buffer of ${money0(a.buffer)}.`
      : a.verdict === 'tight'
        ? `It is tight. With ${money(amount)} today, ${low}, into your buffer of ${money0(a.buffer)}.`
        : `Not without running short: with ${money(amount)} today, ${low}.`;
  return reply(a.room > 0 && a.verdict !== 'yes' ? `${text} Up to ${money0(a.room)} would fit.` : text, {
    facts: [
      ...(a.freeToSpend === null ? [] : [{ label: 'Free to spend now', value: money(a.freeToSpend) }]),
      { label: 'The most that fits today', value: money(a.room) },
      { label: 'Looked ahead until', value: dayName(a.until) },
    ],
    links: [{ label: 'Try another day or amount', href: '#home' }],
    more: ['How much can I still spend?'],
  });
}

async function balances(c: Db, userId: string, savings: boolean): Promise<Reply> {
  const { rows } = await c.query<{ name: string; type: string; balance: number }>(
    `SELECT name, type, coalesce(balance, 0)::bigint AS balance FROM account
      WHERE user_id = $1 AND status = 'active' AND is_own ${savings ? `AND type = 'savings'` : ''} ORDER BY type, name`,
    [userId],
  );
  if (!rows.length)
    return reply(savings ? 'You have no savings account in the app.' : 'You have no accounts in the app yet.');
  const total = rows.reduce((a, r) => a + r.balance, 0);
  return reply(
    rows.length === 1
      ? `There is ${money(total)} on ${rows[0].name}.`
      : `You have ${money(total)} ${savings ? 'in savings' : 'in all'}, on ${rows.length} accounts.`,
    {
      facts: rows.length > 1 ? rows.map((r) => ({ label: r.name, value: money(r.balance) })) : [],
      links: [{ label: 'See what you own and owe', href: '#picture' }],
      more: ['How much can I still spend?'],
    },
  );
}

async function upcoming(c: Db, userId: string, today: Day, i: Extract<Intent, { kind: 'upcoming' }>): Promise<Reply> {
  const args: unknown[] = [userId, today, addDays(today, AFFORD_DAYS)];
  let where = i.income
    ? ` AND f.amount_expected > 0 AND coalesce(s.type, '') <> 'transfer'`
    : i.about
      ? ''
      : ' AND f.amount_expected < 0';
  if (i.about) {
    args.push(like(i.about));
    where += ` AND (coalesce(f.label, '') ILIKE $4 OR coalesce(s.label, '') ILIKE $4 OR coalesce(m.display_name, '') ILIKE $4 OR coalesce(s.type, '') ILIKE $4)`;
  }
  const { rows } = await c.query<{ name: string; day: Day; amount: number }>(
    `SELECT coalesce(f.label, ${SERIES}) AS name, f.expected_date AS day, f.amount_expected::bigint AS amount
       FROM forecast_item f LEFT JOIN recurring_series s ON s.id = f.recurring_series_id LEFT JOIN merchant m ON m.id = s.merchant_id
      WHERE f.user_id = $1 AND f.status = 'expected' AND f.source <> 'estimate' AND f.expected_date BETWEEN $2 AND $3${where}
      ORDER BY f.expected_date, f.amount_expected LIMIT 6`,
    [...args],
  );
  const what = i.about ? `for “${i.about}”` : i.income ? 'to come in' : 'to pay';
  if (!rows.length)
    return reply(`I see nothing expected ${what} in the coming three months.`, {
      links: [{ label: 'See your outlook', href: '#outlook' }],
    });
  const [next] = rows;
  const inDays = diffDays(next.day, today);
  const whenText = inDays === 0 ? 'today' : inDays === 1 ? 'tomorrow' : `on ${dayName(next.day)}, in ${inDays} days`;
  return reply(
    next.amount > 0
      ? `${next.name} is expected ${whenText}: about ${money(next.amount)}.`
      : `${next.name} is due ${whenText}: about ${money(-next.amount)}.`,
    {
      facts: rows.slice(1).map((r) => ({
        label: `${dayName(r.day).replace(/^\w+ /, '')} · ${r.name}`,
        value: money(Math.abs(r.amount)),
      })),
      links: [{ label: 'See everything that is coming', href: '#outlook' }],
      more: ['How much can I still spend?'],
    },
  );
}

const PER_MONTH: Record<string, number> = {
  weekly: 52 / 12,
  four_weekly: 13 / 12,
  monthly: 1,
  quarterly: 1 / 3,
  half_yearly: 1 / 6,
  yearly: 1 / 12,
};

async function fixed(c: Db, userId: string): Promise<Reply> {
  const { rows } = await c.query<{ name: string; amount: number; cadence: string }>(
    `SELECT ${SERIES} AS name, abs(s.amount_expected)::bigint AS amount, s.cadence FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id
      WHERE s.user_id = $1 AND s.status = 'active' AND s.direction = 'out' AND s.type <> 'transfer'`,
    [userId],
  );
  if (!rows.length)
    return reply('The app has not recognised any fixed costs yet.', {
      links: [{ label: 'See Recurring', href: '#recurring' }],
    });
  const perMonth = rows
    .map((r) => ({ name: r.name, month: Math.round(r.amount * (PER_MONTH[r.cadence] ?? 1)) }))
    .sort((a, b) => b.month - a.month);
  const total = perMonth.reduce((a, r) => a + r.month, 0);
  return reply(
    `Your fixed costs come to about ${money0(total)} a month, over ${times(rows.length, 'recurring payment')}. The largest is ${perMonth[0].name}.`,
    {
      facts: perMonth.slice(0, 5).map((r) => ({ label: r.name, value: `${money0(r.month)} a month` })),
      links: [{ label: 'See them all', href: '#recurring' }],
      more: ['What is coming up?'],
    },
  );
}

async function goals(c: Db, userId: string): Promise<Reply> {
  const { rows } = await c.query<{ name: string; balance: number; target: number; day: Day }>(
    `SELECT name, balance::bigint AS balance, target_amount::bigint AS target, target_date AS day FROM goal
      WHERE user_id = $1 AND status = 'active' ORDER BY target_date`,
    [userId],
  );
  if (!rows.length)
    return reply('You have no goals yet. Add one under Goals and the app helps you save for it.', {
      links: [{ label: 'Add a goal', href: '#goals' }],
    });
  const saved = rows.reduce((a, r) => a + r.balance, 0);
  return reply(
    `You saved ${money0(saved)} towards ${rows.length === 1 ? `your goal ${rows[0].name}` : `your ${rows.length} goals`}.`,
    {
      facts: rows.slice(0, 6).map((r) => ({
        label: r.name,
        value: `${money0(r.balance)} of ${money0(r.target)} (${Math.min(100, Math.round((r.balance / Math.max(1, r.target)) * 100))}%)`,
      })),
      links: [{ label: 'See your goals', href: '#goals' }],
    },
  );
}

async function search(c: Db, userId: string, about: string, span: Span | null): Promise<Reply> {
  const args: unknown[] = [userId, like(about)];
  if (span) args.push(span.from, span.to);
  const r = (
    await c.query<{ n: number; out: number; came: number; last: Day | null }>(
      `SELECT count(*)::int AS n, coalesce(sum(-t.amount - t.shared_out) FILTER (WHERE t.amount < 0), 0)::bigint AS out,
              coalesce(sum(t.amount) FILTER (WHERE t.amount > 0), 0)::bigint AS came, max(t.booking_date) AS last
         FROM transaction t LEFT JOIN merchant m ON m.id = t.merchant_id
        WHERE t.user_id = $1 AND t.status <> 'reversed' AND (t.description ILIKE $2 OR coalesce(t.counterparty_name, '') ILIKE $2 OR m.display_name ILIKE $2)
          ${span ? 'AND t.booking_date BETWEEN $3 AND $4' : ''}`,
      args,
    )
  ).rows[0];
  if (!r.n)
    return {
      ...reply(`I do not know that one, and found no transactions with “${about}”.`, { more: EXAMPLES.slice(0, 4) }),
      understood: false,
    };
  return reply(
    `I found ${times(r.n, 'transaction')} with “${about}”${span ? ` ${span.label}` : ''}${r.out ? `: ${money(r.out)} paid` : ''}${r.came ? `${r.out ? ' and' : ':'} ${money(r.came)} received` : ''}. The last one was on ${dayName(r.last!)}.`,
    {
      links: [
        { label: 'See them', href: `#transactions?q=${encodeURIComponent(about)}${span ? `&${range(span)}` : ''}` },
      ],
    },
  );
}

/** Answers a question from the user's own data. `fts` is free to spend as it was last worked out. */
export async function ask(
  c: Db,
  userId: string,
  today: Day,
  question: string,
  fts: FreeToSpend | null,
): Promise<AskAnswer> {
  const i = understand(question, today, allCategories());
  const answer = async (): Promise<Reply> => {
    switch (i.kind) {
      case 'explain': {
        const g = GLOSSARY.find((x) => x.topic === i.topic)!;
        return reply(g.text, { links: g.link ? [g.link] : [] });
      }
      case 'afford':
        return fits(c, userId, today, i.amount, fts);
      case 'free':
        return free(fts);
      case 'balance':
        return balances(c, userId, i.savings);
      case 'upcoming':
        return upcoming(c, userId, today, i);
      case 'fixed':
        return fixed(c, userId);
      case 'goals':
        return goals(c, userId);
      case 'income':
        return income(c, userId, i.span);
      case 'biggest':
        return biggest(c, userId, i.span);
      case 'spent':
        return spent(c, userId, i);
      case 'search':
        return search(c, userId, i.about, i.span);
      default:
        return {
          ...reply(
            'I did not understand that. Try one of these, or type a shop or a word to search your transactions.',
            { more: EXAMPLES },
          ),
          understood: false,
        };
    }
  };
  return { question: question.trim(), ...(await answer()) };
}
