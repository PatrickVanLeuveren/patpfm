/**
 * What the user adds by hand: recurring patterns, one-off expected payments, and tags on
 * transactions. Plus the single-transaction view.
 */

export const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
export const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
export const CADENCES = ['weekly', 'four_weekly', 'monthly', 'quarterly', 'half_yearly', 'yearly'];
export const UNKNOWN_MERCHANT = '00000000-0000-0000-0000-000000000000';

/** Tags are lower case, at most 30 characters, at most 10 per transaction. Returns null when one is not usable. */
export function cleanTags(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length > 10) return null;
  const out = new Set<string>();
  for (const t of v) {
    const s = typeof t === 'string' ? t.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, ' ') : '';
    if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,29}$/u.test(s)) return null;
    out.add(s);
  }
  return [...out].sort();
}

