/**
 * The merchant directory (name, logo, website, location) and the manual entry points for the
 * three inbound feeds: transactions, categories per transaction and merchant data.
 *
 * The feed endpoints take the same records as the Kafka topics in docs/technical-spec.md and run
 * them through the handlers a consumer would call, so adding the consumers later changes where
 * records come from, not what happens to them.
 */
import type { Recompute } from './recompute-types.js';
import { today } from './dates.js';
import { type Client } from './db.js';
import { cleanDescriptor } from './enrich.js';
import { assignMerchant } from './ledger.js';
import { UNKNOWN_MERCHANT, allCategories, categoryById, categoryIcon, categoryLabel } from './reference.js';
import { isUuid } from './values.js';

export const text = (v: unknown, max: number) =>
  typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null;
/** A web address we are willing to show or load: https, or a path on this site (the built-in logos). */
export const link = (v: unknown) =>
  typeof v === 'string' && v.length <= 500 && (/^https:\/\/[^\s<>"']+$/.test(v) || /^\/[\w./-]+$/.test(v)) ? v : null;

export const TOPICS = {
  transactions: 'pfm.transactions.v1',
  categories: 'pfm.transaction-categories.v1',
  merchants: 'pfm.merchants.v1',
  'direct-debits': 'pfm.direct-debits.v1',
  'payment-orders': 'pfm.payment-orders.v1',
  'transfer-results': 'pfm.transfer-results.v1',
};

/** Finds a category by our own code (the dotted path, e.g. living.groceries) or its id. */
export function categoryByCode(scheme: unknown, code: unknown) {
  if (typeof code !== 'string' || (scheme !== undefined && scheme !== null && scheme !== 'pfm')) return undefined;
  const key = code.trim().toLowerCase();
  return categoryById(key) ?? allCategories().find((c) => c.path === key);
}

export interface MerchantRecord {
  merchantId?: unknown;
  name?: unknown;
  logoUrl?: unknown;
  website?: unknown;
  latitude?: unknown;
  longitude?: unknown;
  address?: unknown;
  city?: unknown;
  country?: unknown;
  categoryCode?: unknown;
  descriptors?: unknown;
  subscription?: unknown;
}
interface CleanMerchant {
  id: string | null;
  name: string | null;
  logoUrl?: string | null;
  website?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  categoryId?: string;
  descriptors: string[];
  subscription?: boolean;
}

/** Checks a merchant record. Returns the reason when it cannot be used. Fields that are left out stay as they are; null clears them. */
export function cleanMerchant(r: MerchantRecord): CleanMerchant | string {
  if (!r || typeof r !== 'object') return 'not a record';
  const out: CleanMerchant = { id: null, name: null, descriptors: [] };
  if (r.merchantId !== undefined) {
    if (!isUuid(r.merchantId)) return 'merchantId is not valid';
    out.id = r.merchantId;
  }
  if (r.name !== undefined) {
    out.name = text(r.name, 80);
    if (!out.name) return 'name must be 1 to 80 characters';
  }
  if (!out.id && !out.name) return 'name is required';
  for (const k of ['logoUrl', 'website'] as const)
    if (r[k] !== undefined) {
      if (r[k] !== null && r[k] !== '' && !link(r[k])) return `${k} must start with https://`;
      out[k] = r[k] ? (r[k] as string) : null;
    }
  for (const [k, max] of [
    ['address', 160],
    ['city', 80],
    ['country', 2],
  ] as const)
    if (r[k] !== undefined) {
      if (r[k] !== null && r[k] !== '' && !text(r[k], max)) return `${k} is too long`;
      out[k] = r[k] ? (r[k] as string).trim() : null;
    }
  if (r.latitude !== undefined || r.longitude !== undefined) {
    const gone = (v: unknown) => v === null || v === '' || v === undefined;
    if (gone(r.latitude) && gone(r.longitude)) out.latitude = out.longitude = null;
    else {
      const lat = Number(r.latitude),
        lon = Number(r.longitude);
      if (
        gone(r.latitude) ||
        gone(r.longitude) ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lon) ||
        Math.abs(lat) > 90 ||
        Math.abs(lon) > 180
      )
        return 'latitude (-90 to 90) and longitude (-180 to 180) go together';
      out.latitude = lat;
      out.longitude = lon;
    }
  }
  if (r.categoryCode !== undefined && r.categoryCode !== null && r.categoryCode !== '') {
    const cat = categoryByCode('pfm', r.categoryCode);
    if (!cat) return `unknown categoryCode ${String(r.categoryCode)}`;
    out.categoryId = cat.id;
  }
  if (r.descriptors !== undefined) {
    if (!Array.isArray(r.descriptors) || r.descriptors.length > 20)
      return 'descriptors must be a list of at most 20 texts';
    for (const d of r.descriptors) {
      const v = typeof d === 'string' ? cleanDescriptor(d) : '';
      // Short fragments would claim unrelated payments.
      if (v.length < 4 || v.length > 80)
        return `descriptor "${String(d)}" must be 4 to 80 characters once bank noise is removed`;
      out.descriptors.push(v);
    }
  }
  if (r.subscription !== undefined) {
    if (typeof r.subscription !== 'boolean') return 'subscription must be true or false';
    out.subscription = r.subscription;
  }
  return out;
}

/** Adds the merchant or updates the one with the same id or name; then claims earlier payments that match its descriptors. */
export async function upsertMerchant(
  c: Client,
  m: CleanMerchant,
  recompute: Recompute,
): Promise<{ id: string; created: boolean; matched: number } | string> {
  let id = m.id;
  if (id === UNKNOWN_MERCHANT) return 'this merchant cannot be changed';
  if (id && !(await c.query(`SELECT 1 FROM merchant WHERE id = $1`, [id])).rowCount) return 'unknown merchantId';
  if (!id)
    id =
      (
        await c.query(
          `SELECT id FROM merchant WHERE lower(display_name) = lower($1) AND id <> $2 ORDER BY created_at LIMIT 1`,
          [m.name, UNKNOWN_MERCHANT],
        )
      ).rows[0]?.id ?? null;
  const created = !id;
  if (!id)
    id = (await c.query(`INSERT INTO merchant (display_name, source) VALUES ($1, 'external') RETURNING id`, [m.name]))
      .rows[0].id as string;
  const sets: string[] = [],
    args: unknown[] = [id];
  const set = (col: string, v: unknown) => {
    if (v !== undefined) {
      args.push(v);
      sets.push(`${col} = $${args.length}`);
    }
  };
  if (m.name) set('display_name', m.name);
  set('logo_url', m.logoUrl);
  set('website', m.website);
  set('latitude', m.latitude);
  set('longitude', m.longitude);
  set('address', m.address);
  set('city', m.city);
  set('country', m.country?.toUpperCase());
  set('default_category_id', m.categoryId);
  set('is_subscription', m.subscription);
  if (sets.length) await c.query(`UPDATE merchant SET ${sets.join(', ')} WHERE id = $1`, args);
  for (const d of m.descriptors)
    await c.query(
      `INSERT INTO merchant_alias (kind, value, merchant_id) VALUES ('descriptor', $1, $2) ON CONFLICT (kind, value) DO UPDATE SET merchant_id = EXCLUDED.merchant_id`,
      [d, id],
    );

  // Earlier payments that had no merchant and carry one of the descriptors now get this one.
  let matched = 0;
  if (m.descriptors.length) {
    const category = (await c.query(`SELECT default_category_id FROM merchant WHERE id = $1`, [id])).rows[0]
      .default_category_id as string | null;
    const like = m.descriptors.map((d) => `%${d.split(' ')[0].replace(/[%_\\]/g, '\\$&')}%`);
    const rows = (
      await c.query(
        `SELECT id, user_id, description, counterparty_name FROM transaction
       WHERE merchant_id = $1 AND (upper(description) LIKE ANY($2) OR upper(coalesce(counterparty_name, '')) LIKE ANY($2))`,
        [UNKNOWN_MERCHANT, like],
      )
    ).rows;
    const perUser = new Map<string, string[]>();
    for (const r of rows) {
      const d = cleanDescriptor(`${r.counterparty_name ?? ''} ${r.description}`);
      if (m.descriptors.some((a) => d.includes(a))) perUser.set(r.user_id, [...(perUser.get(r.user_id) ?? []), r.id]);
    }
    for (const [userId, ids] of perUser) {
      await assignMerchant(c, userId, ids, id, category);
      await recompute(c, userId, today(), { type: 'settings', detail: { merchant: id, matched: ids.length } });
      matched += ids.length;
    }
  }
  return { id, created, matched };
}

export const MERCHANT_COLS = `m.id, m.display_name AS name, m.logo_url AS "logoUrl", m.website, m.latitude, m.longitude, m.address, m.city, m.country,
  m.default_category_id AS "categoryId", m.is_subscription AS subscription, m.source`;
export const merchantOut = (r: any) => ({
  ...r,
  category: r.categoryId ? categoryLabel(r.categoryId) : null,
  icon: r.categoryId ? categoryIcon(r.categoryId) : null,
  categoryCode: r.categoryId ? categoryById(r.categoryId)?.path : null,
});
