import { FREE_TO_SPEND_GRAPH } from './calc.js';
import type { Client } from './db.js';

export const UNKNOWN_MERCHANT = '00000000-0000-0000-0000-000000000000';
export const UNCATEGORISED = 'other.uncategorised';

type Kind = 'income' | 'expense' | 'transfer';
// path, name, kind, essential
const TAXONOMY: [string, string, Kind, boolean][] = [
  ['income', 'Income', 'income', false],
  ['income.salary', 'Salary', 'income', false],
  ['income.benefits', 'Benefits', 'income', false],
  ['income.other', 'Other income', 'income', false],
  ['living', 'Living', 'expense', true],
  ['living.housing', 'Housing', 'expense', true],
  ['living.housing.rent', 'Rent', 'expense', true],
  ['living.housing.energy', 'Energy', 'expense', true],
  ['living.housing.water', 'Water', 'expense', true],
  ['living.housing.internet_tv', 'Internet and TV', 'expense', true],
  ['living.groceries', 'Groceries', 'expense', true],
  ['living.phone', 'Phone', 'expense', true],
  ['living.health', 'Health', 'expense', true],
  ['living.health.insurance', 'Health insurance', 'expense', true],
  ['living.health.pharmacy', 'Pharmacy', 'expense', true],
  ['transport', 'Transport', 'expense', true],
  ['transport.car', 'Car', 'expense', true],
  ['transport.car.fuel', 'Fuel', 'expense', true],
  ['transport.car.insurance', 'Car insurance', 'expense', true],
  ['transport.car.road_tax', 'Road tax', 'expense', true],
  ['transport.car.maintenance', 'Maintenance', 'expense', true],
  ['transport.car.parking', 'Parking', 'expense', false],
  ['transport.public', 'Public transport', 'expense', true],
  ['leisure', 'Leisure', 'expense', false],
  ['leisure.eating_out', 'Eating out', 'expense', false],
  ['leisure.eating_out.restaurants', 'Restaurants', 'expense', false],
  ['leisure.eating_out.takeaway', 'Takeaway', 'expense', false],
  ['leisure.eating_out.coffee', 'Coffee', 'expense', false],
  ['leisure.subscriptions', 'Subscriptions', 'expense', false],
  ['leisure.hobbies', 'Hobbies and sport', 'expense', false],
  ['leisure.holidays', 'Holidays', 'expense', false],
  ['shopping', 'Shopping', 'expense', false],
  ['shopping.clothing', 'Clothing', 'expense', false],
  ['shopping.electronics', 'Electronics', 'expense', false],
  ['shopping.online', 'Online shopping', 'expense', false],
  ['finance', 'Finance', 'expense', true],
  ['finance.loan', 'Loans', 'expense', true],
  ['finance.taxes', 'Taxes', 'expense', true],
  ['transfers', 'Transfers', 'transfer', false],
  ['transfers.own_accounts', 'Between own accounts', 'transfer', false],
  ['other', 'Other', 'expense', false],
  ['other.cash', 'Cash withdrawals', 'expense', false],
  ['other.uncategorised', 'Uncategorised', 'expense', false],
];

// display name, default category, descriptor aliases, is subscription
const MERCHANTS: [string, string, string[], boolean?][] = [
  ['Employer BV', 'income.salary', ['EMPLOYER BV']],
  ['Child Benefit Office', 'income.benefits', ['KINDERBIJSLAG']],
  ['Woonstad Housing', 'living.housing.rent', ['WOONSTAD']],
  ['NoordEnergie', 'living.housing.energy', ['NOORDENERGIE']],
  ['WaterNet Regio', 'living.housing.water', ['WATERNET REGIO']],
  ['GlasNet', 'living.housing.internet_tv', ['GLASNET']],
  ['MobiTel', 'living.phone', ['MOBITEL']],
  ['Zorgzeker', 'living.health.insurance', ['ZORGZEKER']],
  ['AutoPolis Direct', 'transport.car.insurance', ['AUTOPOLIS']],
  ['Road Tax Office', 'transport.car.road_tax', ['MOTORRIJTUIGENBELASTING']],
  ['KredietBank', 'finance.loan', ['KREDIETBANK']],
  ['Municipal Taxes', 'finance.taxes', ['GEMEENTE BELASTINGEN']],
  ['StreamMax', 'leisure.subscriptions', ['STREAMMAX'], true],
  ['MusicBox', 'leisure.subscriptions', ['MUSICBOX'], true],
  ['CloudDrive', 'leisure.subscriptions', ['CLOUDDRIVE'], true],
  ['FitPoint', 'leisure.hobbies', ['FITPOINT'], true],
  ['Supermarkt Plein', 'living.groceries', ['SUPERMARKT PLEIN', 'SM PLEIN']],
  ['Verse Markt', 'living.groceries', ['VERSE MARKT']],
  ['Budget Foods', 'living.groceries', ['BUDGET FOODS']],
  ['Drogist De Linde', 'living.health.pharmacy', ['DROGIST DE LINDE']],
  ['Restaurant De Kade', 'leisure.eating_out.restaurants', ['REST DE KADE', 'RESTAURANT DE KADE']],
  ['Pizzeria Napoli', 'leisure.eating_out.restaurants', ['PIZZERIA NAPOLI']],
  ['Bezorgd Eten', 'leisure.eating_out.takeaway', ['BEZORGD ETEN']],
  ['Koffiehuis Noord', 'leisure.eating_out.coffee', ['KOFFIEHUIS NOORD']],
  ['TankPunt', 'transport.car.fuel', ['TANKPUNT']],
  ['Garage Van Dijk', 'transport.car.maintenance', ['GARAGE VAN DIJK']],
  ['ParkeerService', 'transport.car.parking', ['PARKEERSERVICE']],
  ['OV Reizen', 'transport.public', ['OV REIZEN']],
  ['Modehuis Lente', 'shopping.clothing', ['MODEHUIS LENTE']],
  ['ElektroWereld', 'shopping.electronics', ['ELEKTROWERELD']],
  ['Webwinkel Kado', 'shopping.online', ['WEBWINKEL KADO']],
  ['Boekhandel Pagina', 'leisure.hobbies', ['BOEKHANDEL PAGINA']],
  ['ReisBureau Zon', 'leisure.holidays', ['REISBUREAU ZON']],
  ['Cash machine', 'other.cash', ['GELDAUTOMAAT']],
];

export interface Category {
  id: string;
  path: string;
  level: number;
  name: string;
  kind: Kind;
  essential: boolean;
  parentId: string | null;
}

let byPath = new Map<string, Category>();
let byId = new Map<string, Category>();

export async function loadCategories(c: Client | { query: Client['query'] }) {
  const { rows } = await c.query(
    `SELECT id, path::text AS path, level, name->>'en' AS name, kind, is_essential, parent_id FROM category WHERE owner_user_id IS NULL ORDER BY path`,
  );
  byPath = new Map();
  byId = new Map();
  for (const r of rows) {
    const cat: Category = { id: r.id, path: r.path, level: r.level, name: r.name, kind: r.kind, essential: r.is_essential, parentId: r.parent_id };
    byPath.set(cat.path, cat);
    byId.set(cat.id, cat);
  }
}

export const categoryByPath = (p: string) => {
  const c = byPath.get(p);
  if (!c) throw new Error(`unknown category ${p}`);
  return c;
};
export const categoryById = (id: string) => byId.get(id);
export const allCategories = () => [...byPath.values()];
/** "Living › Housing › Energy" */
export const categoryLabel = (id: string) => {
  const c = byId.get(id);
  if (!c) return '';
  const parts = c.path.split('.');
  return parts.map((_, i) => byPath.get(parts.slice(0, i + 1).join('.'))?.name).join(' › ');
};

const ICONS: [string, string][] = [
  ['income.salary', '💼'], ['income', '💸'], ['living.housing.energy', '⚡'], ['living.housing.water', '💧'], ['living.housing.internet_tv', '📶'],
  ['living.housing', '🏠'], ['living.groceries', '🛒'], ['living.phone', '📱'], ['living.health', '💊'], ['living', '🏠'],
  ['transport.car.fuel', '⛽'], ['transport.car.parking', '🅿️'], ['transport.public', '🚆'], ['transport', '🚗'],
  ['leisure.eating_out.coffee', '☕'], ['leisure.eating_out.takeaway', '🥡'], ['leisure.eating_out', '🍝'], ['leisure.subscriptions', '📺'],
  ['leisure.hobbies', '🏋️'], ['leisure.holidays', '✈️'], ['leisure', '🎉'], ['shopping.clothing', '👕'], ['shopping.electronics', '🎧'],
  ['shopping', '🛍️'], ['finance.taxes', '🧾'], ['finance', '🏦'], ['transfers', '🔁'], ['other.cash', '💶'], ['other', '📦'],
];
/** Emoji for a category: the most specific match on its path. */
export const categoryIcon = (id: string) => {
  const path = byId.get(id)?.path ?? '';
  return ICONS.find(([p]) => path === p || path.startsWith(p + '.'))?.[1] ?? '📦';
};

export async function seedReference(c: Client) {
  const { rows } = await c.query('SELECT count(*)::int AS n FROM category');
  if (rows[0].n === 0) {
    const ids = new Map<string, string>();
    for (const [path, name, kind, essential] of TAXONOMY) {
      const parent = path.includes('.') ? ids.get(path.slice(0, path.lastIndexOf('.'))) : null;
      const r = await c.query(
        `INSERT INTO category (parent_id, path, level, name, kind, is_essential) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [parent, path, path.split('.').length, JSON.stringify({ en: name }), kind, essential],
      );
      ids.set(path, r.rows[0].id);
    }
    await c.query(`INSERT INTO merchant (id, display_name, default_category_id) VALUES ($1, 'Unknown', $2)`, [
      UNKNOWN_MERCHANT,
      ids.get(UNCATEGORISED),
    ]);
    for (const [name, cat, aliases, sub] of MERCHANTS) {
      const r = await c.query(
        `INSERT INTO merchant (display_name, default_category_id, is_subscription, source) VALUES ($1, $2, $3, 'curated') RETURNING id`,
        [name, ids.get(cat), !!sub],
      );
      for (const a of aliases)
        await c.query(`INSERT INTO merchant_alias (kind, value, merchant_id) VALUES ('descriptor', $1, $2)`, [a, r.rows[0].id]);
    }
  }
  await c.query(
    `INSERT INTO calculation (ref, name, description, folder, track_history, status)
     VALUES ('sys.free_to_spend', 'Free to spend', 'Balance plus expected income minus expected payments, day-to-day spending and buffer', 'System', true, 'active')
     ON CONFLICT (ref) DO NOTHING`,
  );
  // The definition of the system calculation is a graph, upgraded in place when it changes.
  await c.query(
    `INSERT INTO calculation_version (calculation_id, version, graph, output_type, compiled_sql, data_source, time_dependent)
     SELECT id, 1, $1, 'money', '', 'mixed', true FROM calculation WHERE ref = 'sys.free_to_spend'
     ON CONFLICT (calculation_id, version) DO UPDATE SET graph = EXCLUDED.graph`, [JSON.stringify(FREE_TO_SPEND_GRAPH)]);
  await c.query(`UPDATE calculation SET active_version = 1 WHERE ref = 'sys.free_to_spend' AND active_version IS NULL`);
  await loadCategories(c);
}
