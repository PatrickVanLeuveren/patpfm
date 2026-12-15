/**
 * Index funds behind an investment plan: how the deposits are split over funds, the units that
 * bought at each day's price, and what that is worth now, by fund, asset class and region.
 *
 * The bank shows the deposits; the split is the user's; the prices come from an emulated price feed
 * (a growth line per fund with swings around it, the same on every run), not from a market. No advice: the app shows the user's own spread
 * and makes no suggestion about it.
 */
import { type Client } from './db.js';
import { addDays, diffDays, type Day } from './dates.js';
import { investmentDeposits, type InvestmentFacts } from './investments.js';
import { msg, t } from './i18n.js';

export type AssetClass = 'shares' | 'bonds' | 'property';
export type Region = 'north_america' | 'europe' | 'asia_pacific' | 'emerging';
export const ASSET_CLASSES: Record<AssetClass, string> = {
  shares: msg('Shares'),
  bonds: msg('Bonds'),
  property: msg('Property'),
};
export const REGIONS: Record<Region, string> = {
  north_america: msg('North America'),
  europe: msg('Europe'),
  asia_pacific: msg('Asia-Pacific'),
  emerging: msg('Emerging markets'),
};

export interface Fund {
  id: string;
  name: string;
  asset: AssetClass;
  regions: Record<Region, number>;
  /** Ongoing charges, percent a year. */
  ter: number;
  /**
   * The emulated price: growth a year (log), how far the price typically swings around that line,
   * and the price on the start day, in cents.
   */
  drift: number;
  swing: number;
  start: number;
}
/** Index funds of a made-up fund house, as a provider would offer them. */
export const FUNDS: Fund[] = [
  {
    id: 'world',
    name: 'Kompasroos World Equity Index',
    asset: 'shares',
    regions: { north_america: 74, europe: 15, asia_pacific: 11, emerging: 0 },
    ter: 0.12,
    drift: 0.075,
    swing: 0.05,
    start: 100_00,
  },
  {
    id: 'emerging',
    name: 'Kompasroos Emerging Markets Equity Index',
    asset: 'shares',
    regions: { north_america: 0, europe: 0, asia_pacific: 0, emerging: 100 },
    ter: 0.2,
    drift: 0.06,
    swing: 0.07,
    start: 40_00,
  },
  {
    id: 'europe',
    name: 'Kompasroos Europe Equity Index',
    asset: 'shares',
    regions: { north_america: 0, europe: 100, asia_pacific: 0, emerging: 0 },
    ter: 0.1,
    drift: 0.065,
    swing: 0.055,
    start: 50_00,
  },
  {
    id: 'smallcap',
    name: 'Kompasroos Global Small Cap Index',
    asset: 'shares',
    regions: { north_america: 62, europe: 20, asia_pacific: 12, emerging: 6 },
    ter: 0.25,
    drift: 0.07,
    swing: 0.07,
    start: 25_00,
  },
  {
    id: 'globalbond',
    name: 'Kompasroos Global Bond Index (euro hedged)',
    asset: 'bonds',
    regions: { north_america: 45, europe: 32, asia_pacific: 15, emerging: 8 },
    ter: 0.1,
    drift: 0.025,
    swing: 0.015,
    start: 10_00,
  },
  {
    id: 'eurogov',
    name: 'Kompasroos Euro Government Bond Index',
    asset: 'bonds',
    regions: { north_america: 0, europe: 100, asia_pacific: 0, emerging: 0 },
    ter: 0.08,
    drift: 0.02,
    swing: 0.02,
    start: 20_00,
  },
  {
    id: 'property',
    name: 'Kompasroos Global Property Index',
    asset: 'property',
    regions: { north_america: 60, europe: 15, asia_pacific: 22, emerging: 3 },
    ter: 0.18,
    drift: 0.05,
    swing: 0.06,
    start: 30_00,
  },
];
const FUND = new Map(FUNDS.map((f) => [f.id, f]));
export const fundById = (id: string) => FUND.get(id);

/** The first day of the emulated price feed. */
export const PRICES_FROM = '2015-01-01' as Day;

// A small seeded generator, so a fund's prices are the same on every run.
const seedOf = (s: string) => {
  let h = 2166136261;
  for (const ch of s) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};
const mulberry = (a: number) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const normal = (r: () => number) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
/**
 * Weekly log prices from the start day, per fund, built once: the growth line plus a swing that is
 * pulled back towards it (half of it gone in about four months). So prices go up and down from week
 * to week, but over a few years the growth wins, as an example should show without promising it.
 */
const walks = new Map<string, number[]>();
const WEEKS = 52 * 30;
/**
 * Picked from sixty so an example plan (€250 a month for two years, 70% world, 10% emerging, 20% bonds)
 * stays above what was put in for every day from 2026 to 2030: 1.6% to 13.4% a year, money-weighted.
 */
const SEED = 's51:';
const PULL = Math.exp(-1 / 52 / 0.5);
function walk(f: Fund): number[] {
  let w = walks.get(f.id);
  if (w) return w;
  const r = mulberry(seedOf(SEED + f.id)),
    shock = f.swing * Math.sqrt(1 - PULL * PULL);
  let x = 0;
  w = [];
  for (let i = 0; i <= WEEKS; i++) {
    if (i) x = x * PULL + shock * normal(r);
    w.push(Math.log(f.start) + (f.drift * i) / 52 + x);
  }
  walks.set(f.id, w);
  return w;
}
/** The emulated price of one unit on a day, in cents (between two weeks, in between). */
export function priceOn(fundId: string, d: Day): number {
  const f = FUND.get(fundId);
  if (!f) throw new Error(`Unknown fund ${fundId}`);
  const w = walk(f),
    x = Math.max(0, Math.min(WEEKS, diffDays(d, PRICES_FROM) / 7)),
    i = Math.floor(x),
    k = x - i;
  return Math.round(Math.exp(w[i] + (w[Math.min(WEEKS, i + 1)] - w[i]) * k) * 100) / 100;
}

export interface FundSplit {
  fund: string;
  weight: number;
}
export class FundsError extends Error {
  constructor(message: string) {
    super(message);
  }
}

/** Reads the split: up to six different funds of the list, whole percentages that add up to 100. */
export function readFunds(v: unknown): FundSplit[] | null {
  if (v == null || (Array.isArray(v) && v.length === 0)) return null;
  if (!Array.isArray(v) || v.length > 6) throw new FundsError(t('Choose one to six funds'));
  const out: FundSplit[] = [];
  for (const x of v as Record<string, unknown>[]) {
    if (typeof x?.fund !== 'string' || !FUND.has(x.fund)) throw new FundsError(t('Choose funds from the list'));
    if (out.some((o) => o.fund === x.fund)) throw new FundsError(t('Each fund once'));
    if (!(Number.isInteger(x.weight) && (x.weight as number) >= 1 && (x.weight as number) <= 100))
      throw new FundsError(t('Each share is a whole percentage from 1 to 100'));
    out.push({ fund: x.fund, weight: x.weight as number });
  }
  if (out.reduce((s, o) => s + o.weight, 0) !== 100) throw new FundsError(t('The shares must add up to 100%'));
  return out;
}

export interface Holding {
  fund: string;
  units: number;
  putIn: number;
}
/**
 * The units per fund after the deposits up to a day: each deposit buys by the split at that day's
 * price; money coming back sells the same share of every fund. putIn follows the same shares.
 */
export function holdingsOn(deposits: { date: Day; amount: number }[], split: FundSplit[], d: Day): Holding[] {
  const h = new Map(split.map((s) => [s.fund, { fund: s.fund, units: 0, putIn: 0 }]));
  for (const x of deposits) {
    if (x.date > d) break;
    if (x.amount < 0) {
      for (const s of split) {
        const o = h.get(s.fund)!,
          cents = (-x.amount * s.weight) / 100;
        o.units += cents / priceOn(s.fund, x.date);
        o.putIn += cents;
      }
    } else if (x.amount > 0) {
      const value = [...h.values()].reduce((v, o) => v + o.units * priceOn(o.fund, x.date), 0);
      const share = value > 0 ? Math.min(1, x.amount / value) : 0;
      for (const o of h.values()) {
        o.units *= 1 - share;
        o.putIn *= 1 - share;
      }
    }
  }
  return [...h.values()];
}

/** Shares of a whole, largest first; past four the rest folds into Other (four colours). */
export function shares<K extends string>(parts: { key: K; label: string; value: number }[], max = 4) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const sorted = parts.filter((p) => p.value > 0).sort((a, b) => b.value - a.value);
  const head = sorted.length > max ? sorted.slice(0, max - 1) : sorted;
  const rest = sorted.length > max ? sorted.slice(max - 1).reduce((s, p) => s + p.value, 0) : 0;
  const rows = [...head, ...(rest ? [{ key: 'other' as K, label: t('Other'), value: rest }] : [])];
  return rows.map((p) => ({
    ...p,
    value: Math.round(p.value),
    pct: total ? Math.round((p.value / total) * 1000) / 10 : 0,
  }));
}

/** A point of the value over time: worth at that day's prices, and put in up to then (all plans with a split). */
export interface ValuePoint {
  date: Day;
  value: number;
  putIn: number;
}

/** Weekly points back from today to the first deposit, oldest first. */
export function valueHistory(
  plans: { deposits: { date: Day; amount: number }[]; split: FundSplit[] }[],
  today: Day,
): ValuePoint[] {
  const first = plans.flatMap((p) => p.deposits.filter((d) => d.amount < 0).map((d) => d.date)).sort()[0];
  if (!first) return [];
  const dates: Day[] = [];
  for (let d = today; d >= first && dates.length < 52 * 30; d = addDays(d, -7)) dates.unshift(d);
  if (dates[0] > first) dates.unshift(first);
  return dates.map((date) => {
    let value = 0,
      putIn = 0;
    for (const p of plans)
      for (const h of holdingsOn(p.deposits, p.split, date)) {
        value += h.units * priceOn(h.fund, date);
        putIn += h.putIn;
      }
    return { date, value: Math.round(value), putIn: Math.round(putIn) };
  });
}

/**
 * The money-weighted return a year (as XIRR): the rate at which the deposits, grown to today, are
 * worth what the funds are worth now. Null for less than a year: annualising a few months misleads.
 */
export function moneyWeighted(flows: { date: Day; amount: number }[], value: number, today: Day): number | null {
  const out = flows.filter((f) => f.amount !== 0);
  if (!out.length || diffDays(today, out[0].date) < 365) return null;
  const fv = (r: number) => out.reduce((s, f) => s - f.amount * (1 + r) ** (diffDays(today, f.date) / 365), 0) - value;
  let lo = -0.99,
    hi = 1;
  if (fv(lo) * fv(hi) > 0) return null;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (fv(lo) * fv(mid) <= 0) hi = mid;
    else lo = mid;
  }
  return Math.round(((lo + hi) / 2) * 1000) / 10;
}

export async function portfolio(c: Pick<Client, 'query'>, userId: string, today: Day) {
  const rows = (
    await c.query(
      `SELECT p.series_id AS id, p.facts, p.example, coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label)) AS name, s.amount_expected::float8 AS amount
     FROM financial_product p JOIN recurring_series s ON s.id = p.series_id LEFT JOIN merchant m ON m.id = s.merchant_id
     WHERE p.user_id = $1 AND p.kind = 'investment' AND p.status = 'active' ORDER BY s.created_at, p.series_id`,
      [userId],
    )
  ).rows;
  const plans = [];
  const all = new Map<string, { value: number; putIn: number }>();
  const withSplit: { deposits: { date: Day; amount: number }[]; split: FundSplit[] }[] = [];
  for (const r of rows) {
    const f = r.facts as InvestmentFacts,
      deposits = await investmentDeposits(c, userId, r.id);
    const putIn = deposits.reduce((s, d) => s - d.amount, 0);
    const split = f.funds ?? null;
    if (split) withSplit.push({ deposits, split });
    const funds = split
      ? holdingsOn(deposits, split, today).map((h) => {
          const fund = FUND.get(h.fund)!,
            price = priceOn(h.fund, today),
            value = Math.round(h.units * price);
          const e = all.get(h.fund) ?? { value: 0, putIn: 0 };
          all.set(h.fund, { value: e.value + value, putIn: e.putIn + h.putIn });
          return {
            fund: h.fund,
            name: fund.name,
            asset: fund.asset,
            weight: split.find((s) => s.fund === h.fund)!.weight,
            units: Math.round(h.units * 10_000) / 10_000,
            price,
            value,
            putIn: Math.round(h.putIn),
            result: Math.round(value - h.putIn),
          };
        })
      : null;
    const value = funds ? funds.reduce((s, x) => s + x.value, 0) : null;
    plans.push({
      id: r.id,
      name: r.name ?? t('Investment plan'),
      example: r.example,
      monthly: Math.abs(r.amount),
      putIn: Math.round(putIn),
      firstOn: deposits.find((d) => d.amount < 0)?.date ?? null,
      funds,
      value,
      result: value === null ? null : Math.round(value - putIn),
      yours: f.value != null ? { value: f.value, on: f.valueOn } : null,
    });
  }
  const held = [...all.entries()].map(([id, x]) => ({ fund: FUND.get(id)!, ...x }));
  const value = held.reduce((s, h) => s + h.value, 0),
    putIn = held.reduce((s, h) => s + h.putIn, 0);
  const byAsset = new Map<AssetClass, number>(),
    byRegion = new Map<Region, number>();
  for (const h of held) {
    byAsset.set(h.fund.asset, (byAsset.get(h.fund.asset) ?? 0) + h.value);
    for (const [k, w] of Object.entries(h.fund.regions) as [Region, number][])
      byRegion.set(k, (byRegion.get(k) ?? 0) + (h.value * w) / 100);
  }
  // Value over time and returns, for the plans with a split. Deposits are negative, money back positive.
  const history = valueHistory(withSplit, today);
  const flows = withSplit.flatMap((x) => x.deposits).sort((a, b) => (a.date < b.date ? -1 : 1));
  const yearAgo = addDays(today, -365),
    then = history.find((h) => h.date >= yearAgo);
  const year =
    history.length && history[0].date <= yearAgo && then
      ? (() => {
          const putInYear = flows.filter((f) => f.date > then.date).reduce((s, f) => s - f.amount, 0);
          return {
            from: then.date,
            valueThen: then.value,
            putIn: Math.round(putInYear),
            gain: Math.round(value - then.value - putInYear),
          };
        })()
      : null;
  return {
    today: today,
    pricesOn: today,
    emulated: true,
    plans,
    history,
    returns: held.length
      ? { since: history[0]?.date ?? null, moneyWeightedPct: moneyWeighted(flows, value, today), year }
      : null,
    totals: held.length
      ? {
          value,
          putIn: Math.round(putIn),
          result: Math.round(value - putIn),
          costsYear: Math.round(held.reduce((s, h) => s + (h.value * h.fund.ter) / 100, 0)),
        }
      : null,
    composition: held.length
      ? {
          byFund: shares(held.map((h) => ({ key: h.fund.id, label: h.fund.name, value: h.value }))),
          byAsset: shares([...byAsset].map(([k, v]) => ({ key: k, label: t(ASSET_CLASSES[k]), value: v }))),
          byRegion: shares([...byRegion].map(([k, v]) => ({ key: k, label: t(REGIONS[k]), value: v }))),
        }
      : null,
    funds: FUNDS.map((f) => ({
      id: f.id,
      name: f.name,
      asset: f.asset,
      regions: f.regions,
      ter: f.ter,
      price: priceOn(f.id, today),
      yearAgo: priceOn(f.id, addDays(today, -365)),
    })),
  };
}
