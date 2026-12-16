/**
 * Ask: a question in plain words, answered from the user's own figures. Nothing leaves the app
 * and no language model reads along: `understand` recognises a set of everyday questions by
 * their words (what was spent on what and when, what came in, free to spend, whether something
 * fits, balances, what is coming, fixed costs, goals, what a term means), and whatever it does
 * not recognise becomes a search in the transactions. Questions are not stored.
 *
 * A question can be asked in English or in Dutch, whatever language the app speaks to the user: the
 * Dutch words stand next to the English ones. The answer is written in the user's language.
 */
import { AFFORD_DAYS, afford } from './afford.js';
import { addDays, addMonths, diffDays, monthStart, toDate, type Day } from './dates.js';
import type { Client } from './db.js';
import { SERIES } from './explain.js';
import { GLOSSARY } from './glossary.js';
import { msg, plural, t, translate } from './i18n.js';
import { locale } from './language.js';
import { givenName } from './recurring.js';
import type { FreeToSpend } from './recompute-types.js';
import { allCategories, categoryName, type Category } from './reference.js';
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

/** Questions to start from; shown in the user's language (`t(example)`), and understood in both. */
export const EXAMPLES = [
  msg('What did I spend on groceries last month?'),
  msg('How much can I still spend?'),
  msg('Can I afford €200?'),
  msg('What is coming up?'),
  msg('What are my fixed costs?'),
  msg('What is a direct debit?'),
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
/** The same months in Dutch; april, september, november and december are written the same. */
const MAANDEN = [
  'januari',
  'februari',
  'maart',
  'april',
  'mei',
  'juni',
  'juli',
  'augustus',
  'september',
  'oktober',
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
  // In Dutch, next to the Dutch names of the categories themselves.
  eten: 'living.groceries',
  supermarkt: 'living.groceries',
  supermarkten: 'living.groceries',
  afhaal: 'leisure.eating_out',
  bezorgen: 'leisure.eating_out',
  kleren: 'shopping.clothing',
  vakanties: 'leisure.holidays',
  reizen: 'leisure.holidays',
  sportschool: 'leisure.hobbies',
  dokter: 'living.health',
  huisarts: 'living.health',
  tandarts: 'living.health',
  trein: 'transport.public',
  ov: 'transport.public',
  drankjes: 'leisure.going_out',
  kroeg: 'leisure.going_out',
  belasting: 'finance.taxes',
  benzine: 'transport.car.fuel',
  tanken: 'transport.car.fuel',
};
/** Words that say nothing about what is searched for. */
const NOISE = new Set(
  'a an the i me my mine did do does have has had is are was were be been am what whats which how much many often when where who can could would should will it its this that these those of on at to from for in with by and or so far than then there here spend spent spending pay paid paying payments payment cost costs costed buy bought go went gone get got money euro euros eur total all any still now about per up out show find search list tell give please transactions transaction ever each every time times'.split(
    ' ',
  ),
);

/** The same in Dutch. They are only left out of a question that has Dutch words in it, so a shop named "De Bijenkorf" in an English one is searched as before. */
const NOISE_NL = new Set(
  'de het een ik me mij mijn heb hebt heeft had hadden ben bent is zijn was waren wordt wat welke hoe hoeveel veel vaak wanneer waar wie kan kun kunt kon zou zal moet mag wil dit dat deze die van op aan naar voor in met door bij om te en of dus dan er daar hier uitgeven uitgegeven uitgaven besteed besteden betaal betaald betalen betaling betalingen kost kosten gekost koop kopen gekocht ga ging gegaan krijg kreeg gekregen geld euro totaal alle alles nog nu over per uit toon zoek vind laat zien geef vertel alsjeblieft graag transacties transactie ooit elke elk keer keren tot al ook'.split(
    ' ',
  ),
);
/** Words only a Dutch question has. */
const DUTCH =
  / (ik|mijn|heb|hoeveel|wat|wanneer|welke|hoe|waar|het|een|aan|bij|deze|dit|vorige|vorig|afgelopen|uitgegeven|betaald|gekocht) /;

const UPCOMING_WORDS = new Set(
  'when due coming upcoming next expected bill bills salary wage wages income payday come paid wanneer verwacht verwachte volgende aankomend aankomende eraan komt komen rekening rekeningen salaris loon inkomen betaaldag uitbetaald binnen binnenkort gepland staat'.split(
    ' ',
  ),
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

const monthLabel = (first: Day, where: string) =>
  toDate(first).toLocaleDateString(where, { month: 'long', year: 'numeric', timeZone: 'UTC' });
// A span's label is not shown: it says in English which days are meant, and `whenText` writes them in the user's language.
const monthOf = (first: Day, today: Day): Span => {
  const end = addDays(addMonths(first, 1), -1);
  return { label: `in ${monthLabel(first, 'en-GB')}`, from: first, to: end < today ? end : today };
};
const UNITS: Record<string, 'day' | 'week' | 'month'> = {
  day: 'day',
  dag: 'day',
  dagen: 'day',
  week: 'week',
  weken: 'week',
  month: 'month',
  maand: 'month',
  maanden: 'month',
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
    take(/ (?:so far )?today | vandaag /, () => ({ label: msg('today'), from: today, to: today })) ??
    take(/ yesterday | gisteren /, () => ({
      label: msg('yesterday'),
      from: addDays(today, -1),
      to: addDays(today, -1),
    })) ??
    take(
      / (?:in |over |during )?(?:the )?(?:last|past) (\d{1,3}) (day|week|month)s? | (?:in |over )?(?:de )?(?:afgelopen|laatste) (\d{1,3}) (dag|dagen|week|weken|maand|maanden) /,
      (m) => {
        const n = Number(m[1] ?? m[3]);
        const unit = UNITS[m[2] ?? m[4]];
        if (!n) return null;
        const from =
          unit === 'month' ? addDays(addMonths(today, -n), 1) : addDays(today, -n * (unit === 'week' ? 7 : 1) + 1);
        return { label: `in the last ${n} ${unit}${n === 1 ? '' : 's'}`, from, to: today };
      },
    ) ??
    take(/ (?:so far )?this week | deze week /, () => ({ label: msg('this week'), from: monday, to: today })) ??
    take(/ last week | (?:vorige|afgelopen) week /, () => ({
      label: msg('last week'),
      from: addDays(monday, -7),
      to: addDays(monday, -1),
    })) ??
    take(/ (?:so far )?this month | deze maand /, () => ({ label: msg('this month'), from: first, to: today })) ??
    take(/ (?:last|previous) month | (?:vorige|afgelopen) maand /, () => ({
      ...monthOf(addMonths(first, -1), today),
      label: msg('last month'),
    })) ??
    take(/ (?:so far )?this year | dit jaar /, () => ({ label: msg('this year'), from: `${year}-01-01`, to: today })) ??
    take(/ (?:last|previous) year | (?:vorig|afgelopen) jaar /, () => ({
      label: msg('last year'),
      from: `${year - 1}-01-01`,
      to: `${year - 1}-12-31`,
    })) ??
    take(
      new RegExp(` (?:in |during |for )?(${[...new Set([...MONTHS, ...MAANDEN])].join('|')})(?: (20\\d\\d))? `),
      (m) => {
        const index = MONTHS.indexOf(m[1]) >= 0 ? MONTHS.indexOf(m[1]) : MAANDEN.indexOf(m[1]);
        const month = String(index + 1).padStart(2, '0');
        // Without a year: the last time that month was, this year's when it has started.
        const y = m[2] ? Number(m[2]) : `${year}-${month}-01` <= today ? year : year - 1;
        const from = `${y}-${month}-01`;
        return from <= today ? monthOf(from, today) : null;
      },
    ) ??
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
    // The Dutch name, whatever language is running: a question is understood in both.
    const dutch = tidy(translate('nl', k.name)).trim();
    if (dutch !== name) names.push([dutch, k]);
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

const wordsOf = (text: string, dutch = false) =>
  text
    .replace(/[€.,]/g, ' ')
    .split(' ')
    .filter((w) => w.length > 1 && !NOISE.has(w) && !(dutch && NOISE_NL.has(w)) && !/^\d+$/.test(w))
    .join(' ');

/** What a question asks. Pure: the words, today and the categories there are. */
export function understand(question: string, today: Day, categories: Named[]): Intent {
  const text = tidy(question);
  if (!text.trim()) return { kind: 'unknown' };
  const has = (re: RegExp) => re.test(text);
  const dutch = DUTCH.test(text);

  // What a term means: asked as a meaning, and not about the user's own ("what is my buffer").
  if (
    has(
      /^ (what is|what are|whats|what does|explain|how does|how do|why|meaning of|define|wat is|wat zijn|wat betekent|wat betekenen|leg uit|uitleg|hoe werkt|hoe werken|waarom|betekenis van) /,
    ) &&
    !has(/ (my|i|mijn|ik) /)
  ) {
    const hit = GLOSSARY.flatMap((g) => g.words.map((w) => [w, g.topic] as const))
      .sort((a, b) => b[0].length - a[0].length)
      .find(([w]) => text.includes(` ${w} `) || text.includes(` ${w}s `));
    if (hit) return { kind: 'explain', topic: hit[1] };
  }
  if (
    has(
      / afford | can i (buy|pay|spend) .*\d| is there room for | veroorloven | kan ik .*\d.* (kopen|betalen|uitgeven|missen) | is er ruimte voor /,
    )
  ) {
    const amount = amountOf(text);
    return amount ? { kind: 'afford', amount } : { kind: 'free' };
  }
  if (
    has(
      / my (safety )?buffer | free to spend | left to spend | (can|may) i (still )?spend | (do i have|have i|is|is there|have i got) (still )?(anything |something |much )?left | how much .* left | mijn buffer | vrij te besteden | vrij besteedbaar | (kan|mag) ik (nog )?(uitgeven|besteden) | (heb ik|is er|houd ik|hou ik|blijft er) (nog )?(iets |wat |veel |geld )?over | hoeveel (geld )?(heb|houd|hou) ik (nog )?over /,
    )
  )
    return { kind: 'free' };
  if (
    has(
      / balance| how much (money )?(do i have|have i|is)( got)?( in| on| saved| now|$| )| (in|on) my (savings|account)| my savings | saved up | saldo | hoeveel (geld )?(heb ik|staat er|is er|staat)( nu)? (op|gespaard|in totaal) | op mijn (spaarrekening|betaalrekening|rekening|rekeningen) | mijn spaargeld | gespaard /,
    )
  )
    return { kind: 'balance', savings: has(/ (sav(ings|ed)|spaar[a-z]*|gespaard) /) };

  const when = spanOf(text, today);
  const rest = when?.rest ?? text;
  if (
    !when &&
    has(
      / when | due | coming up | upcoming | next (bill|payment|salary|income|rent)| expected | still to (come|pay) | bills? this | wanneer | (komt|komen) (er )?(nog )?(eraan|aan) | aankomende? | volgende (rekening|betaling|salaris|inkomen|huur)| verwachte? | nog te (komen|betalen) | binnenkort /,
    )
  ) {
    const income =
      has(
        / (salary|wage|wages|income|payday|paid|get paid|come in|coming in|salaris|loon|inkomen|betaaldag|uitbetaald|binnen) /,
      ) && !has(/ (bill|rent|pay for|rekening|huur) /);
    return {
      kind: 'upcoming',
      income,
      about: wordsOf(text, dutch)
        .split(' ')
        .filter((w) => !UPCOMING_WORDS.has(w))
        .join(' '),
    };
  }
  if (
    has(
      / subscriptions? | fixed costs? | recurring | direct debits | monthly (costs|bills|payments) | abonnement(en)? | vaste (lasten|kosten) | terugkerende? | automatische incassos? | maandelijkse (kosten|lasten|rekeningen|betalingen) | maandlasten /,
    ) &&
    !when
  )
    return { kind: 'fixed' };
  if (has(/ goals? | saving for | savings? targets? | doel(en)? | sparen voor | spaardoel(en)? /))
    return { kind: 'goals' };

  const span: Span = when?.span ?? { label: 'this month', from: monthStart(today), to: today };
  if (
    has(
      / income | came in | come in | earn(ed)? | salary | wages? | receive(d)? | got paid | inkomen | inkomsten | binnengekomen | kwam (er )?binnen | verdien | verdiend | salaris | loon | ontvangen | ontving /,
    )
  )
    return { kind: 'income', span };
  if (has(/ (biggest|largest|most expensive|highest|grootste|duurste|hoogste) /)) return { kind: 'biggest', span };

  const named = categoryIn(rest, categories);
  const about = wordsOf(named ? '' : rest, dutch);
  if (
    named ||
    has(
      / spen[dt]| pa(y|id) | cost| how much | how often | what did | bought | buy | uitgegeven | uitgeef | uitgaven | besteed | betaald | betaal | gekost | hoeveel | hoe vaak | wat heb ik | gekocht | koop /,
    )
  ) {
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
  toDate(d).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const range = (s: Span) => `from=${s.from}&to=${s.to}`;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** The days to compare a span with: the month, the same stretch of the year or the same number of days before. Null for other long spans. */
export const earlier = (s: Span): Span | null => {
  const days = diffDays(s.to, s.from) + 1;
  if (s.from.endsWith('-01-01') && days > 31)
    return { label: msg('the same days the year before'), from: addMonths(s.from, -12), to: addMonths(s.to, -12) };
  if (s.from.endsWith('-01') && days <= 31) {
    const to = addMonths(s.to, -1);
    return { label: msg('the month before'), from: addMonths(s.from, -1), to: to < s.from ? to : addDays(s.from, -1) };
  }
  if (days > 62) return null;
  return {
    label: days === 1 ? msg('the day before') : days === 7 ? msg('the week before') : `the ${days} days before`,
    from: addDays(s.from, -days),
    to: addDays(s.from, -1),
  };
};

/**
 * The days of a question as an answer says them, in the running language. A span's `label` is the
 * English one, whatever language the question was in: it is the key of the Dutch text.
 */
function whenText(s: Span): string {
  const last = /^in the last (\d+) (day|week|month)s?$/.exec(s.label);
  if (last) {
    const n = Number(last[1]);
    return last[2] === 'day'
      ? plural(n, 'in the last {n} day', 'in the last {n} days')
      : last[2] === 'week'
        ? plural(n, 'in the last {n} week', 'in the last {n} weeks')
        : plural(n, 'in the last {n} month', 'in the last {n} months');
  }
  if (/^in \d{4}$/.test(s.label)) return t('in {year}', { year: s.label.slice(3) });
  if (s.label.startsWith('in ')) return t('in {month}', { month: monthLabel(s.from, locale()) });
  return t(s.label);
}
/** The days a span is compared with, as an answer says them. */
function earlierText(b: Span): string {
  const days = /^the (\d+) days before$/.exec(b.label);
  return days ? t('the {n} days before', { n: days[1] }) : t(b.label);
}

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
  const when = whenText(i.span);
  const name = category ? categoryName(category).toLowerCase() : '';
  const href = `#transactions?${category ? `category=${category.id}&` : i.about ? `q=${encodeURIComponent(i.about)}&` : ''}${range(i.span)}${category || i.about ? '' : '&direction=out'}`;
  const thisYear = category
    ? t('What did I spend on {category} this year?', { category: name })
    : t('What did I spend this year?');
  if (!now.n)
    return reply(
      category
        ? t('You spent nothing on {category} {when}.', { category: name, when })
        : i.about
          ? t('You spent nothing at “{about}” {when}: I found no payments with those words.', { about: i.about, when })
          : t('You spent nothing {when}.', { when }),
      {
        links: i.about
          ? [{ label: t('Search all your transactions'), href: `#transactions?q=${encodeURIComponent(i.about)}` }]
          : [],
        more: [thisYear],
      },
    );
  const b = earlier(i.span);
  const then = b && (await sum(b));
  const facts = [
    { label: t('Payments'), value: String(now.n) },
    { label: t('On average'), value: money(Math.round(now.spent / now.n)) },
    ...(b && then ? [{ label: capital(earlierText(b)), value: money(then.spent) }] : []),
  ];
  const diff = now.spent - (then?.spent ?? 0);
  const compare =
    !b || !then || then.spent === 0
      ? ''
      : Math.abs(diff) < Math.max(100, then.spent * 0.02)
        ? t('About the same as {earlier}.', { earlier: earlierText(b) })
        : diff > 0
          ? t('That is {amount} more than {earlier}.', { amount: money0(Math.abs(diff)), earlier: earlierText(b) })
          : t('That is {amount} less than {earlier}.', { amount: money0(Math.abs(diff)), earlier: earlierText(b) });
  const amount = money(now.spent);
  const text = category
    ? plural(
        now.n,
        'You spent {amount} on {category} {when}, in {n} payment.',
        'You spent {amount} on {category} {when}, in {n} payments.',
        { amount, category: name, when },
      )
    : i.about
      ? plural(
          now.n,
          'You spent {amount} at “{about}” {when}, in {n} payment.',
          'You spent {amount} at “{about}” {when}, in {n} payments.',
          { amount, about: i.about, when },
        )
      : plural(now.n, 'You spent {amount} {when}, in {n} payment.', 'You spent {amount} {when}, in {n} payments.', {
          amount,
          when,
        });
  return reply(compare ? `${text} ${compare}` : text, {
    facts,
    links: [{ label: t('See these payments'), href }],
    more: category ? [thisYear] : [t('What was my biggest payment this month?')],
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
  const when = whenText(span);
  if (!rows.length) return reply(t('Nothing came in {when}.', { when }), { more: [t('When is my salary due?')] });
  const vars = { amount: money(total), when, name: givenName(rows[0].name) };
  return reply(
    rows.length > 1
      ? t('{amount} came in {when}, most of it from {name}.', vars)
      : t('{amount} came in {when}, from {name}.', vars),
    {
      facts: rows.slice(0, 4).map((r) => ({ label: givenName(r.name), value: money(r.amount) })),
      links: [{ label: t('See what came in'), href: `#transactions?direction=in&${range(span)}` }],
      more: [t('When is my salary due?')],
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
  const when = whenText(span);
  if (!rows.length) return reply(t('You paid nothing {when}.', { when }));
  return reply(
    t('Your largest payment {when} was {amount} to {name}, on {day}.', {
      when,
      amount: money(rows[0].amount),
      name: givenName(rows[0].name),
      day: dayName(rows[0].day),
    }),
    {
      facts: rows
        .slice(1)
        .map((r) => ({ label: t('Then: {name}', { name: givenName(r.name) }), value: money(r.amount) })),
      links: [{ label: t('Open the payment'), href: `#transactions/${rows[0].id}` }],
    },
  );
}

function free(fts: FreeToSpend | null): Reply {
  if (!fts)
    return reply(t('I cannot say yet: free to spend is worked out once your accounts have transactions.'), {
      understood: true,
    });
  const b = fts.breakdown;
  const day = dayName(fts.periodEnd);
  return reply(
    fts.amount > 0
      ? plural(
          fts.daysLeft,
          'You can still spend {amount} until {day}: about {perDay} a day for {n} day.',
          'You can still spend {amount} until {day}: about {perDay} a day for {n} days.',
          { amount: money(fts.amount), day, perDay: money(fts.perDay) },
        )
      : t('There is nothing free to spend until {day}: you are {amount} short of what is already spoken for.', {
          day,
          amount: money(-fts.amount),
        }),
    {
      facts: [
        { label: t('On your accounts'), value: money(b.balance) },
        { label: t('Income still expected'), value: money(b.expectedIncome) },
        { label: t('Payments still to come'), value: money(b.expectedPayments) },
        { label: t('Kept as buffer'), value: money(b.buffer) },
      ],
      links: [{ label: t('See how it adds up'), href: '#home' }],
      more: [t('Can I afford €100?'), t('What is coming up?')],
    },
  );
}

async function fits(c: Db, userId: string, today: Day, amount: number, fts: FreeToSpend | null): Promise<Reply> {
  const a = await afford(c, userId, today, { amount, on: today }, fts);
  const vars = {
    amount: money(amount),
    day: dayName(a.lowest.date),
    low: money(a.lowest.balance),
    buffer: money0(a.buffer),
  };
  const text =
    a.verdict === 'yes'
      ? t(
          'Yes, {amount} fits today: your balance would be lowest on {day}, at {low}, above your buffer of {buffer}.',
          vars,
        )
      : a.verdict === 'tight'
        ? t(
            'It is tight. With {amount} today, your balance would be lowest on {day}, at {low}, into your buffer of {buffer}.',
            vars,
          )
        : t('Not without running short: with {amount} today, your balance would be lowest on {day}, at {low}.', vars);
  const room = t('Up to {room} would fit.', { room: money0(a.room) });
  return reply(a.room > 0 && a.verdict !== 'yes' ? `${text} ${room}` : text, {
    facts: [
      ...(a.freeToSpend === null ? [] : [{ label: t('Free to spend now'), value: money(a.freeToSpend) }]),
      { label: t('The most that fits today'), value: money(a.room) },
      { label: t('Looked ahead until'), value: dayName(a.until) },
    ],
    links: [{ label: t('Try another day or amount'), href: '#home' }],
    more: [t('How much can I still spend?')],
  });
}

async function balances(c: Db, userId: string, savings: boolean): Promise<Reply> {
  const { rows } = await c.query<{ name: string; type: string; balance: number }>(
    `SELECT name, type, coalesce(balance, 0)::bigint AS balance FROM account
      WHERE user_id = $1 AND status = 'active' AND is_own ${savings ? `AND type = 'savings'` : ''} ORDER BY type, name`,
    [userId],
  );
  if (!rows.length)
    return reply(savings ? t('You have no savings account in the app.') : t('You have no accounts in the app yet.'));
  const total = rows.reduce((a, r) => a + r.balance, 0);
  return reply(
    rows.length === 1
      ? t('There is {amount} on {account}.', { amount: money(total), account: rows[0].name })
      : savings
        ? t('You have {amount} in savings, on {n} accounts.', { amount: money(total), n: rows.length })
        : t('You have {amount} in all, on {n} accounts.', { amount: money(total), n: rows.length }),
    {
      facts: rows.length > 1 ? rows.map((r) => ({ label: r.name, value: money(r.balance) })) : [],
      links: [{ label: t('See what you own and owe'), href: '#picture' }],
      more: [t('How much can I still spend?')],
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
  if (!rows.length)
    return reply(
      i.about
        ? t('I see nothing expected for “{about}” in the coming three months.', { about: i.about })
        : i.income
          ? t('I see nothing expected to come in in the coming three months.')
          : t('I see nothing expected to pay in the coming three months.'),
      { links: [{ label: t('See your outlook'), href: '#outlook' }] },
    );
  const [next] = rows;
  const inDays = diffDays(next.day, today);
  const vars = {
    name: givenName(next.name),
    amount: money(Math.abs(next.amount)),
    day: dayName(next.day),
    days: inDays,
  };
  return reply(
    next.amount > 0
      ? inDays === 0
        ? t('{name} is expected today: about {amount}.', vars)
        : inDays === 1
          ? t('{name} is expected tomorrow: about {amount}.', vars)
          : t('{name} is expected on {day}, in {days} days: about {amount}.', vars)
      : inDays === 0
        ? t('{name} is due today: about {amount}.', vars)
        : inDays === 1
          ? t('{name} is due tomorrow: about {amount}.', vars)
          : t('{name} is due on {day}, in {days} days: about {amount}.', vars),
    {
      facts: rows.slice(1).map((r) => ({
        label: `${dayName(r.day).replace(/^\w+ /, '')} · ${givenName(r.name)}`,
        value: money(Math.abs(r.amount)),
      })),
      links: [{ label: t('See everything that is coming'), href: '#outlook' }],
      more: [t('How much can I still spend?')],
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
    return reply(t('The app has not recognised any fixed costs yet.'), {
      links: [{ label: t('See Recurring'), href: '#recurring' }],
    });
  const perMonth = rows
    .map((r) => ({ name: givenName(r.name), month: Math.round(r.amount * (PER_MONTH[r.cadence] ?? 1)) }))
    .sort((a, b) => b.month - a.month);
  const total = perMonth.reduce((a, r) => a + r.month, 0);
  return reply(
    plural(
      rows.length,
      'Your fixed costs come to about {amount} a month, over {n} recurring payment. The largest is {name}.',
      'Your fixed costs come to about {amount} a month, over {n} recurring payments. The largest is {name}.',
      { amount: money0(total), name: perMonth[0].name },
    ),
    {
      facts: perMonth
        .slice(0, 5)
        .map((r) => ({ label: r.name, value: t('{amount} a month', { amount: money0(r.month) }) })),
      links: [{ label: t('See them all'), href: '#recurring' }],
      more: [t('What is coming up?')],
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
    return reply(t('You have no goals yet. Add one under Goals and the app helps you save for it.'), {
      links: [{ label: t('Add a goal'), href: '#goals' }],
    });
  const saved = rows.reduce((a, r) => a + r.balance, 0);
  return reply(
    rows.length === 1
      ? t('You saved {amount} towards your goal {name}.', { amount: money0(saved), name: rows[0].name })
      : t('You saved {amount} towards your {n} goals.', { amount: money0(saved), n: rows.length }),
    {
      facts: rows.slice(0, 6).map((r) => ({
        label: r.name,
        value: t('{balance} of {target} ({pct}%)', {
          balance: money0(r.balance),
          target: money0(r.target),
          pct: Math.min(100, Math.round((r.balance / Math.max(1, r.target)) * 100)),
        }),
      })),
      links: [{ label: t('See your goals'), href: '#goals' }],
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
      ...reply(t('I do not know that one, and found no transactions with “{about}”.', { about }), {
        more: EXAMPLES.slice(0, 4).map((e) => t(e)),
      }),
      understood: false,
    };
  // What was found, and then what was paid and received in it: the sentence ends after either.
  const found = span
    ? plural(r.n, 'I found {n} transaction with “{about}” {when}', 'I found {n} transactions with “{about}” {when}', {
        about,
        when: whenText(span),
      })
    : plural(r.n, 'I found {n} transaction with “{about}”', 'I found {n} transactions with “{about}”', { about });
  const sums = { found, paid: money(r.out), received: money(r.came) };
  const text =
    r.out && r.came
      ? t('{found}: {paid} paid and {received} received.', sums)
      : r.out
        ? t('{found}: {paid} paid.', sums)
        : r.came
          ? t('{found}: {received} received.', sums)
          : `${found}.`;
  return reply(`${text} ${t('The last one was on {day}.', { day: dayName(r.last!) })}`, {
    links: [
      { label: t('See them'), href: `#transactions?q=${encodeURIComponent(about)}${span ? `&${range(span)}` : ''}` },
    ],
  });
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
        return reply(t(g.text), { links: g.link ? [{ label: t(g.link.label), href: g.link.href }] : [] });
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
            t('I did not understand that. Try one of these, or type a shop or a word to search your transactions.'),
            { more: EXAMPLES.map((e) => t(e)) },
          ),
          understood: false,
        };
    }
  };
  return { question: question.trim(), ...(await answer()) };
}
