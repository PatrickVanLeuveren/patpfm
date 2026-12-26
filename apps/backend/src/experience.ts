/**
 * How much of the app a user sees. Every user is in one of four groups, from "just the basics" to
 * "everything". A group has a layout: the pages in the menu and the elements on each page, in
 * order. Four layouts come with the app (one per group); an administrator makes others, gives one
 * to a group, or gives one to a single user.
 *
 * Which layout a user gets, first that applies:
 *   1. the layout of their own, when an administrator gave them one;
 *   2. the layout an administrator gave to their group;
 *   3. the layout of their group that comes with the app.
 *
 * A layout only arranges and hides: a page that is not in the menu still opens from a link, and
 * nothing here decides what a user may read.
 */
import {
  EXPERIENCES,
  type Experience,
  type ExperienceUser,
  type Layout,
  type LayoutElement,
  type PageInfo,
} from '@patpfm/api-contract';
import { type Client } from './db.js';
import { msg, t } from './i18n.js';
import { isUuid } from './values.js';

type Queryable = Pick<Client, 'query'>;

interface ElementDef {
  id: string;
  name: string;
  about: string;
  width?: 'half' | 'full';
  /** Has a simple variant: the figure without what is behind it. */
  variants?: boolean;
  /** Always on the page. */
  required?: boolean;
  /** Has a place of its own on the page: its width is not for a layout to choose. */
  fixed?: boolean;
}
interface PageDef {
  id: string;
  name: string;
  /** Only in the menu of a user who has this. */
  needs?: string;
  elements: ElementDef[];
}

/** The pages a layout arranges, and the elements on them. The web app draws an element by its id. */
export const PAGES: PageDef[] = [
  {
    id: 'home',
    name: 'Home',
    elements: [
      { id: 'nudges', name: 'New for you', about: 'The newest nudges, or what did not come in' },
      { id: 'measures', name: 'Widgets', about: 'The widgets at the top of the screen' },
      { id: 'cover', name: 'Coverage', about: 'What the app could not place yet' },
      { id: 'tiles', name: 'Pinned calculations', about: 'Results of calculations pinned to Home' },
      {
        id: 'free',
        name: 'Free to spend',
        about: 'The amount; in full with how it is made up, shown three ways',
        width: 'half',
        variants: true,
      },
      { id: 'income', name: 'Your income varies', about: 'A careful month for irregular income', width: 'half' },
      { id: 'comingup', name: 'Coming up', about: 'Payments and incomes of the next 30 days', width: 'half' },
      { id: 'shared', name: 'Shared', about: 'The accounts shown together with someone else' },
      { id: 'allowances', name: 'Money you may be missing', about: 'Allowances and the tax return' },
      { id: 'spending', name: 'Your spending', about: 'This month against the months before', width: 'half' },
      {
        id: 'accounts',
        name: 'Accounts',
        about: 'The accounts; in full with why free to spend moved',
        width: 'half',
        variants: true,
      },
    ],
  },
  {
    // The form to pay or transfer is the page itself; these stand next to it, and Sent lately under it.
    id: 'pay',
    name: 'Pay',
    elements: [
      { id: 'asked', name: 'Asked of you', about: 'Payment requests others sent you', fixed: true },
      { id: 'owed', name: 'Owed to you', about: 'What you split and who paid you back', fixed: true },
      { id: 'scheduled', name: 'Scheduled', about: 'Payments planned for later', fixed: true },
      { id: 'payees', name: 'Payees', about: 'The people and companies you pay', fixed: true },
      { id: 'recent', name: 'Sent lately', about: 'The latest transfers and what the bank did', fixed: true },
    ],
  },
  {
    id: 'insights',
    name: 'Insights',
    elements: [
      { id: 'measures', name: 'Widgets', about: 'The widgets at the top of the screen' },
      { id: 'budgets', name: 'Budgets', about: 'The budget per category and how far it is' },
      { id: 'tiles', name: 'Pinned calculations', about: 'Results of calculations pinned to Insights' },
      {
        id: 'breakdown',
        name: 'Where the money went',
        about: 'Per category, per month, top merchants and tags',
        required: true,
      },
      { id: 'review', name: 'Review', about: 'The review of a month or a year' },
      { id: 'trips', name: 'Trips', about: 'What trips cost' },
    ],
  },
  {
    id: 'outlook',
    name: 'Outlook',
    elements: [
      { id: 'missed', name: 'This did not come in', about: 'Expected money that did not arrive' },
      { id: 'measures', name: 'Widgets', about: 'The widgets at the top of the screen' },
      { id: 'tiles', name: 'Pinned calculations', about: 'Results of calculations pinned to Outlook' },
      { id: 'stats', name: 'Key figures', about: 'Balance, expected in and out, lowest point, buffer' },
      { id: 'projection', name: 'Projected balance', about: 'The balance per day as a line', required: true },
      { id: 'afford', name: 'Can I afford this?', about: 'An amount on a day against the prediction' },
      { id: 'trend', name: 'Where your balance is heading', about: 'The balance over the months' },
      { id: 'nextstep', name: 'One step to turn it around', about: 'Shown when the outlook goes below zero' },
      { id: 'yearahead', name: 'The year ahead', about: 'What a usual month leaves over, per month' },
      { id: 'expected', name: 'Expected payments and incomes', about: 'The list behind the line' },
      { id: 'elsewhere', name: 'On your other accounts', about: 'What is expected outside free to spend' },
      { id: 'seasonal', name: 'Seasonal', about: 'What comes back every year' },
    ],
  },
  {
    id: 'picture',
    name: 'Picture',
    elements: [
      { id: 'stats', name: 'Key figures', about: 'Everything together, in, out and what is kept', required: true },
      { id: 'networth', name: 'What you own and what you owe', about: 'Both sides with their totals' },
      { id: 'have', name: 'What you have', about: 'The accounts and products, and their worth over time' },
      { id: 'products', name: 'Add a product', about: 'Adding a mortgage, investments or an insurance' },
      { id: 'inout', name: 'In and out', about: 'Income against spending per month', width: 'half' },
      { id: 'difference', name: 'The difference', about: 'What was kept, month by month', width: 'half' },
      { id: 'where', name: 'Where it goes', about: 'Spending per category over the period' },
      { id: 'goals', name: 'Your goals in this picture', about: 'The goals against what is kept' },
      { id: 'facts', name: 'What stands out', about: 'Read from all the months there are' },
    ],
  },
  { id: 'mortgage', name: 'Mortgage', needs: 'a mortgage', elements: [] },
  { id: 'investments', name: 'Investments', needs: 'an investment plan', elements: [] },
  { id: 'transactions', name: 'Transactions', elements: [] },
  {
    id: 'recurring',
    name: 'Recurring',
    elements: [
      { id: 'subscriptions', name: 'Subscriptions', about: 'Cost, price rises and free trials' },
      { id: 'insurance', name: 'Insurances', about: 'The insurances among the patterns' },
      { id: 'loans', name: 'Loans', about: 'The loans among the patterns' },
      { id: 'candidates', name: 'Not sure: is this a pattern?', about: 'Found with less certainty' },
      { id: 'announced', name: 'Announced and scheduled', about: 'Direct debits and payment orders' },
      { id: 'planned', name: 'Planned one-offs', about: 'What the user planned once' },
      { id: 'income', name: 'Income', about: 'The patterns that bring money in', required: true },
      { id: 'payments', name: 'Payments', about: 'The patterns that take money out', required: true },
      { id: 'unused', name: 'Not used', about: 'Paused, stopped or rejected patterns' },
    ],
  },
  {
    id: 'goals',
    name: 'Goals',
    elements: [
      { id: 'measures', name: 'Widgets', about: 'The widgets at the top of the screen' },
      { id: 'lifeevents', name: 'Life events', about: 'Moving in together, a home, a wedding, a baby' },
      { id: 'setaside', name: 'Payday and yearly bills', about: 'Moving money on payday; spreading big bills' },
      { id: 'goals', name: 'Your goals', about: 'The goals with their progress', required: true },
      { id: 'pots', name: 'Savings pots', about: 'Each savings account divided over goals and pots' },
      { id: 'challenges', name: 'Challenges', about: 'Saving challenges to start and their results' },
    ],
  },
  { id: 'nudges', name: 'Nudges', elements: [] },
];
const PAGE = new Map(PAGES.map((p) => [p.id, p]));

/** The pages and elements as the admin screen lists them. */
export const pageInfo = (): PageInfo[] =>
  PAGES.map((p) => ({
    id: p.id,
    name: p.name,
    inMenu: true,
    needs: p.needs ?? null,
    elements: p.elements.map((e) => ({
      id: e.id,
      name: e.name,
      about: e.about,
      width: e.width ?? 'full',
      variants: !!e.variants,
      required: !!e.required,
      sizable: !e.fixed,
    })),
  }));

/** The groups. `name` and `description` are what a user reads in Preferences; `who` is for the admin side. */
export const GROUPS: Record<Experience, { name: string; description: string; who: string }> = {
  essentials: {
    name: msg('Just the basics'),
    description: msg('What you can spend, what is coming up and your payments. Nothing more.'),
    who: 'Wants one answer: can I spend this? Opens the app for a moment, reads one figure and leaves. Explanations and charts get in the way.',
  },
  guided: {
    name: msg('Staying on track'),
    description: msg(
      'The basics, plus where your money goes, your budgets, your goals and what comes back every month.',
    ),
    who: 'Wants to keep a grip without making it a hobby: looks where the money went, keeps a budget and saves for something. Likes the app to point out what needs attention.',
  },
  planner: {
    name: msg('Planning ahead'),
    description: msg(
      'Also the months ahead, your whole financial picture and the plans for what changes in your life.',
    ),
    who: 'Looks months ahead: can I afford this, what does the year look like, what does a house or a baby do. Wants the reasoning, not every knob.',
  },
  expert: {
    name: msg('Everything'),
    description: msg('Every screen and every figure, with how it is worked out.'),
    who: 'Financially savvy and wants to see and check everything: how each figure is made up, every account, own calculations and widgets.',
  },
};

/** An element as the page has it, unless said otherwise. */
const el = (page: string, id: string, variant: 'full' | 'simple' = 'full'): LayoutElement => {
  const d = PAGE.get(page)!.elements.find((e) => e.id === id)!;
  return { id, width: d.width ?? 'full', variant };
};
const all = (page: string) => PAGE.get(page)!.elements.map((e) => el(page, e.id));
const only = (page: string, ...ids: string[]) => ids.map((id) => el(page, id));

/** The layouts that come with the app, one per group. */
export const BUILT_IN: Record<Experience, Layout> = {
  essentials: {
    nav: ['home', 'pay', 'transactions', 'nudges'],
    pages: {
      // The one figure across the whole row, then what is coming and the accounts side by side.
      home: [
        el('home', 'nudges'),
        { ...el('home', 'free', 'simple'), width: 'full' },
        el('home', 'comingup'),
        el('home', 'accounts', 'simple'),
        { ...el('home', 'spending'), width: 'full' },
      ],
      pay: only('pay', 'asked', 'scheduled', 'payees', 'recent'),
      insights: only('insights', 'breakdown'),
      picture: only('picture', 'stats', 'have', 'facts'),
      outlook: only('outlook', 'missed', 'stats', 'projection', 'expected'),
      recurring: only('recurring', 'subscriptions', 'announced', 'income', 'payments'),
      goals: only('goals', 'goals'),
    },
  },
  guided: {
    nav: ['home', 'pay', 'insights', 'transactions', 'recurring', 'goals', 'nudges'],
    pages: {
      home: [
        el('home', 'nudges'),
        el('home', 'measures'),
        el('home', 'free'),
        el('home', 'income'),
        el('home', 'comingup'),
        el('home', 'allowances'),
        el('home', 'spending'),
        el('home', 'accounts', 'simple'),
        el('home', 'shared'),
      ],
      pay: all('pay'),
      insights: only('insights', 'measures', 'budgets', 'breakdown', 'review'),
      picture: only('picture', 'stats', 'have', 'inout', 'where', 'goals', 'facts'),
      outlook: only('outlook', 'missed', 'stats', 'projection', 'afford', 'nextstep', 'expected'),
      recurring: only(
        'recurring',
        'subscriptions',
        'insurance',
        'loans',
        'candidates',
        'announced',
        'planned',
        'income',
        'payments',
      ),
      goals: only('goals', 'goals', 'setaside', 'challenges'),
    },
  },
  planner: {
    nav: [
      'home',
      'pay',
      'insights',
      'outlook',
      'picture',
      'mortgage',
      'investments',
      'transactions',
      'recurring',
      'goals',
      'nudges',
    ],
    pages: {
      home: all('home').filter((e) => e.id !== 'tiles' && e.id !== 'cover'),
      insights: all('insights').filter((e) => e.id !== 'tiles'),
      outlook: all('outlook').filter((e) => e.id !== 'tiles'),
      pay: all('pay'),
      picture: all('picture'),
      recurring: all('recurring'),
      goals: all('goals'),
    },
  },
  expert: {
    nav: PAGES.map((p) => p.id),
    pages: Object.fromEntries(PAGES.filter((p) => p.elements.length).map((p) => [p.id, all(p.id)])),
  },
};

export const isExperience = (v: unknown): v is Experience => EXPERIENCES.includes(v as Experience);
export const builtInId = (key: Experience) => `builtin:${key}`;
/** The group of a built-in layout's id, or undefined. */
export const builtInOf = (id: unknown): Experience | undefined => {
  const key = typeof id === 'string' && id.startsWith('builtin:') ? id.slice(8) : null;
  return isExperience(key) ? key : undefined;
};

/**
 * A layout as it was sent in, made into one that can be kept: unknown pages and elements are
 * refused, as is an element twice, a page without an element it cannot do without, and a menu
 * without Home.
 */
export function cleanLayout(input: {
  nav: string[];
  pages: Record<string, { id: string; width?: 'half' | 'full'; variant?: 'full' | 'simple' }[]>;
}): Layout | { error: string; field: string } {
  const nav: string[] = [];
  for (const id of input.nav) {
    if (!PAGE.has(id)) return { error: `There is no page "${id}"`, field: 'nav' };
    if (nav.includes(id)) return { error: `${PAGE.get(id)!.name} is in the menu twice`, field: 'nav' };
    nav.push(id);
  }
  if (!nav.includes('home')) return { error: 'Home is always in the menu', field: 'nav' };
  const pages: Layout['pages'] = {};
  for (const p of PAGES.filter((x) => x.elements.length)) {
    const sent = input.pages[p.id];
    // A page the layout says nothing about stays as the app has it.
    if (!sent) {
      pages[p.id] = all(p.id);
      continue;
    }
    const out: LayoutElement[] = [];
    for (const e of sent) {
      const d = p.elements.find((x) => x.id === e.id);
      if (!d) return { error: `${p.name} has no element "${e.id}"`, field: 'pages' };
      if (out.some((x) => x.id === e.id)) return { error: `${d.name} is on ${p.name} twice`, field: 'pages' };
      out.push({
        id: d.id,
        width: d.fixed ? 'full' : (e.width ?? d.width ?? 'full'),
        variant: d.variants ? (e.variant ?? 'full') : 'full',
      });
    }
    const gone = p.elements.find((d) => d.required && !out.some((x) => x.id === d.id));
    if (gone) return { error: `${p.name} does not work without "${gone.name}"`, field: 'pages' };
    pages[p.id] = out;
  }
  const unknown = Object.keys(input.pages).find((k) => !PAGE.get(k)?.elements.length);
  if (unknown) return { error: `There is no page "${unknown}" with elements to arrange`, field: 'pages' };
  return { nav, pages };
}

/** A kept layout, read again: what the app no longer has is left out, so an old layout keeps working. */
function readLayout(config: unknown): Layout {
  const c = (config ?? {}) as Partial<Layout>;
  const nav = (Array.isArray(c.nav) ? c.nav : []).filter((id) => PAGE.has(id));
  const pages: Layout['pages'] = {};
  for (const p of PAGES.filter((x) => x.elements.length)) {
    const kept = c.pages?.[p.id];
    if (!Array.isArray(kept)) {
      pages[p.id] = all(p.id);
      continue;
    }
    const out = kept.filter((e) => p.elements.some((d) => d.id === e.id));
    // An element the page got since and cannot do without is put at the end.
    for (const d of p.elements) if (d.required && !out.some((e) => e.id === d.id)) out.push(el(p.id, d.id));
    pages[p.id] = out;
  }
  return { nav: nav.includes('home') ? nav : ['home', ...nav], pages };
}

/**
 * The group the app would put a user in, from what they have: someone with investments or widgets
 * of their own wants more on their screen than someone with one account and nothing set up.
 */
export async function suggestExperience(
  c: Queryable,
  userId: string,
): Promise<{ type: Experience; reasons: string[] }> {
  const n = (
    await c.query(
      `SELECT
         (SELECT count(*)::int FROM account WHERE user_id = $1 AND status = 'active') AS accounts,
         (SELECT count(*)::int FROM goal WHERE user_id = $1 AND status = 'active') AS goals,
         (SELECT count(*)::int FROM category_budget WHERE user_id = $1) AS budgets,
         (SELECT count(*)::int FROM life_event WHERE user_id = $1 AND state = 'confirmed') AS events,
         (SELECT count(*)::int FROM financial_product WHERE user_id = $1 AND status = 'active' AND kind = 'investment') AS investments,
         (SELECT count(*)::int FROM financial_product WHERE user_id = $1 AND status = 'active' AND kind = 'mortgage') AS mortgages,
         (SELECT count(*)::int FROM custom_widget WHERE user_id = $1) AS widgets`,
      [userId],
    )
  ).rows[0] as Record<string, number>;
  const count = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const expert = [
    n.investments ? 'has an investment plan' : '',
    n.widgets ? `made ${count(n.widgets, 'widget', 'widgets')} of their own` : '',
    n.accounts >= 5 ? `has ${n.accounts} accounts` : '',
  ].filter(Boolean);
  if (expert.length) return { type: 'expert', reasons: expert };
  const planner = [
    n.mortgages ? 'has a mortgage' : '',
    n.events ? `plans ${count(n.events, 'life event', 'life events')}` : '',
    n.goals >= 2 ? `saves for ${n.goals} goals` : '',
    n.goals && n.budgets ? 'has a goal and a budget' : '',
  ].filter(Boolean);
  if (planner.length) return { type: 'planner', reasons: planner };
  const guided = [
    n.goals ? 'saves for a goal' : '',
    n.budgets ? `keeps ${count(n.budgets, 'budget', 'budgets')}` : '',
    n.accounts >= 2 ? `has ${n.accounts} accounts` : '',
  ].filter(Boolean);
  if (guided.length) return { type: 'guided', reasons: guided };
  return { type: 'essentials', reasons: ['has one account at most and no goals, budgets or products'] };
}

/** Puts a user who has no group yet in the one the app suggests. Who has one keeps it. */
export async function assignExperience(c: Queryable, userId: string) {
  const { type } = await suggestExperience(c, userId);
  await c.query(`UPDATE app_user SET experience = $2, experience_by = 'app' WHERE id = $1 AND experience IS NULL`, [
    userId,
    type,
  ]);
}

/** Every user without a group gets one; run when the app starts. */
export async function assignMissingExperiences(c: Queryable) {
  for (const { id } of (await c.query(`SELECT id FROM app_user WHERE experience IS NULL`)).rows)
    await assignExperience(c, id);
}

/** The group of a user, who chose it, and the layout they get. */
export async function experienceOf(c: Queryable, userId: string) {
  const u = (
    await c.query(
      `SELECT u.experience, u.experience_by, own.config AS own, grp.config AS grp
       FROM app_user u
       LEFT JOIN page_layout own ON own.id = u.layout_id
       LEFT JOIN experience_layout x ON x.experience = u.experience
       LEFT JOIN page_layout grp ON grp.id = x.layout_id
       WHERE u.id = $1`,
      [userId],
    )
  ).rows[0];
  // Without a group yet (added a moment ago): the suggestion, until it is kept.
  const type: Experience = isExperience(u?.experience) ? u.experience : (await suggestExperience(c, userId)).type;
  const grp = isExperience(u?.experience) ? u.grp : null;
  return {
    type,
    chosenBy: (u?.experience_by ?? 'app') as 'app' | 'user' | 'administrator',
    personal: !!u?.own,
    layout: u?.own ? readLayout(u.own) : grp ? readLayout(grp) : BUILT_IN[type],
  };
}

/** The groups in the user's language, to choose from. */
export const shownGroups = () =>
  EXPERIENCES.map((key) => ({ key, name: t(GROUPS[key].name), description: t(GROUPS[key].description) }));

/** The user chooses their group. A layout of their own makes way for the group's. */
export async function chooseExperience(c: Queryable, userId: string, type: Experience) {
  await c.query(`UPDATE app_user SET experience = $2, experience_by = 'user', layout_id = NULL WHERE id = $1`, [
    userId,
    type,
  ]);
}

// ---- The admin side ----

/** Everything the admin screen shows: pages, groups, layouts and users. */
export async function layoutsOverview(c: Queryable) {
  const assigned = new Map<string, string>(
    (await c.query(`SELECT experience, layout_id FROM experience_layout`)).rows.map((r) => [r.experience, r.layout_id]),
  );
  const users = (
    await c.query(
      `SELECT id, display_name AS name, login, experience, experience_by, layout_id FROM app_user WHERE status <> 'deleting' ORDER BY created_at`,
    )
  ).rows;
  const custom = (await c.query(`SELECT id, name, description, config FROM page_layout ORDER BY created_at`)).rows;
  const layoutOf = (key: Experience) => assigned.get(key) ?? builtInId(key);
  const shown: ExperienceUser[] = [];
  for (const u of users) {
    const s = await suggestExperience(c, u.id);
    shown.push({
      id: u.id as string,
      name: (u.name ?? '') as string,
      login: u.login as string | null,
      type: isExperience(u.experience) ? u.experience : s.type,
      chosenBy: (u.experience_by ?? 'app') as 'app' | 'user' | 'administrator',
      suggested: s.type,
      reasons: s.reasons,
      layoutId: u.layout_id as string | null,
    });
  }
  return {
    pages: pageInfo(),
    groups: EXPERIENCES.map((key) => ({
      key,
      ...GROUPS[key],
      layoutId: layoutOf(key),
      users: shown.filter((u) => u.type === key).length,
    })),
    layouts: [
      ...EXPERIENCES.map((key) => ({
        id: builtInId(key),
        name: GROUPS[key].name,
        description: 'Comes with the app.',
        builtIn: true,
        layout: BUILT_IN[key],
        groups: EXPERIENCES.filter((g) => layoutOf(g) === builtInId(key)),
        users: 0,
      })),
      ...custom.map((l) => ({
        id: l.id as string,
        name: l.name as string,
        description: l.description as string,
        builtIn: false,
        layout: readLayout(l.config),
        groups: EXPERIENCES.filter((g) => layoutOf(g) === l.id),
        users: shown.filter((u) => u.layoutId === l.id).length,
      })),
    ],
    users: shown,
  };
}

/** The layout with this id, a kept one or one that comes with the app; undefined when there is none. */
async function layoutById(c: Queryable, id: string): Promise<Layout | undefined> {
  const key = builtInOf(id);
  if (key) return BUILT_IN[key];
  if (!isUuid(id)) return undefined;
  const row = (await c.query(`SELECT config FROM page_layout WHERE id = $1`, [id])).rows[0];
  return row ? readLayout(row.config) : undefined;
}

/** A new layout, as a copy of another; `forUser` gives it to that user at once. */
export async function createLayout(
  c: Queryable,
  b: { name: string; description?: string; copyOf: string; forUser?: string },
): Promise<{ id: string } | { error: string; status: 404 }> {
  const from = await layoutById(c, b.copyOf);
  if (!from) return { error: 'The layout to copy does not exist', status: 404 };
  if (b.forUser && !(await c.query(`SELECT 1 FROM app_user WHERE id = $1`, [b.forUser])).rowCount)
    return { error: 'That user does not exist', status: 404 };
  const id = (
    await c.query(`INSERT INTO page_layout (name, description, config) VALUES ($1, $2, $3) RETURNING id`, [
      b.name.trim(),
      (b.description ?? '').trim(),
      JSON.stringify(from),
    ])
  ).rows[0].id as string;
  if (b.forUser) await c.query(`UPDATE app_user SET layout_id = $2 WHERE id = $1`, [b.forUser, id]);
  return { id };
}

export async function changeLayout(c: Queryable, id: string, name: string, description: string, layout: Layout) {
  if (!isUuid(id)) return false;
  return !!(
    await c.query(`UPDATE page_layout SET name = $2, description = $3, config = $4, updated_at = now() WHERE id = $1`, [
      id,
      name.trim(),
      description.trim(),
      JSON.stringify(layout),
    ])
  ).rowCount;
}

/** Removes a layout. Its users go back to the layout of their group; a group's layout is not removed. */
export async function removeLayout(c: Queryable, id: string): Promise<'gone' | 'missing' | 'in-use'> {
  if (!isUuid(id)) return 'missing';
  if ((await c.query(`SELECT 1 FROM experience_layout WHERE layout_id = $1`, [id])).rowCount) return 'in-use';
  return (await c.query(`DELETE FROM page_layout WHERE id = $1`, [id])).rowCount ? 'gone' : 'missing';
}

/** Gives a group a layout: a kept one, or the one that comes with the app. */
export async function assignLayout(c: Queryable, key: Experience, layoutId: string) {
  const builtIn = builtInOf(layoutId);
  if (builtIn) {
    // A built-in layout of another group has to be copied first: the row can only point at a kept one.
    if (builtIn !== key) return false;
    await c.query(`DELETE FROM experience_layout WHERE experience = $1`, [key]);
    return true;
  }
  if (!isUuid(layoutId) || !(await c.query(`SELECT 1 FROM page_layout WHERE id = $1`, [layoutId])).rowCount)
    return false;
  await c.query(
    `INSERT INTO experience_layout (experience, layout_id) VALUES ($1, $2)
     ON CONFLICT (experience) DO UPDATE SET layout_id = EXCLUDED.layout_id`,
    [key, layoutId],
  );
  return true;
}

/** An administrator sets the group of a user, their own layout, or both. */
export async function setUserExperience(
  c: Queryable,
  userId: string,
  b: { type?: Experience; layoutId?: string | null },
): Promise<'done' | 'no-user' | 'no-layout'> {
  if (!isUuid(userId) || !(await c.query(`SELECT 1 FROM app_user WHERE id = $1 FOR UPDATE`, [userId])).rowCount)
    return 'no-user';
  if (b.layoutId && !(await c.query(`SELECT 1 FROM page_layout WHERE id = $1`, [b.layoutId])).rowCount)
    return 'no-layout';
  if (b.type)
    await c.query(`UPDATE app_user SET experience = $2, experience_by = 'administrator' WHERE id = $1`, [
      userId,
      b.type,
    ]);
  if (b.layoutId !== undefined) await c.query(`UPDATE app_user SET layout_id = $2 WHERE id = $1`, [userId, b.layoutId]);
  return 'done';
}
