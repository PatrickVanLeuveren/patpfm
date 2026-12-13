import type { Client } from './db.js';
import { UNKNOWN_MERCHANT, UNCATEGORISED, categoryByPath } from './reference.js';

/** Strips the noise banks add to card and direct-debit descriptors. */
export function cleanDescriptor(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/\b(BEA|SEPA|INCASSO|IDEAL|PAS\d*|NR:?\s*\S+|TERM(INAL)?:?\s*\S+|APPLE PAY|GOOGLE PAY)\b/g, ' ')
    .replace(/\b\d{1,2}[.\-/]\d{1,2}([.\-/]\d{2,4})?\b/g, ' ')
    .replace(/\b\d{1,2}:\d{2}\b/g, ' ')
    .replace(/[*#,;/\\]+/g, ' ')
    .replace(/\b\d{4,}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Fallback when no merchant is known: keyword → category path.
const KEYWORDS: [RegExp, string][] = [
  [/SALAR|LOON/, 'income.salary'],
  [/HUUR|RENT/, 'living.housing.rent'],
  [/SUPERMARKT|MARKT|FOODS/, 'living.groceries'],
  [/RESTAURANT|PIZZ|CAFE|BISTRO/, 'leisure.eating_out.restaurants'],
  [/TANK|FUEL|BENZINE/, 'transport.car.fuel'],
  [/PARKEER|PARKING/, 'transport.car.parking'],
  [/APOTHEEK|DROGIST/, 'living.health.pharmacy'],
  [/BELASTING|TAX/, 'finance.taxes'],
  [/GELDAUTOMAAT|ATM/, 'other.cash'],
];

export interface Enrichment {
  merchantId: string;
  categoryId: string;
  confidence: number;
  descriptor: string;
}

export class Enricher {
  private aliases: [string, string][] = []; // longest alias first
  private merchantCategory = new Map<string, string>();

  static async load(c: Client) {
    const e = new Enricher();
    const a = await c.query(`SELECT value, merchant_id FROM merchant_alias WHERE kind = 'descriptor'`);
    e.aliases = a.rows
      .map((r) => [r.value as string, r.merchant_id as string] as [string, string])
      .sort((x, y) => y[0].length - x[0].length);
    const m = await c.query(`SELECT id, default_category_id FROM merchant WHERE default_category_id IS NOT NULL`);
    for (const r of m.rows) e.merchantCategory.set(r.id, r.default_category_id);
    return e;
  }

  enrich(description: string, counterparty: string | null | undefined, amount: number): Enrichment {
    const descriptor = cleanDescriptor(`${counterparty ?? ''} ${description}`);
    const hit = this.aliases.find(([alias]) => descriptor.includes(alias));
    if (hit) {
      const cat = this.merchantCategory.get(hit[1]);
      return { merchantId: hit[1], categoryId: cat ?? categoryByPath(UNCATEGORISED).id, confidence: 0.95, descriptor };
    }
    for (const [re, path] of KEYWORDS)
      if (re.test(descriptor))
        return { merchantId: UNKNOWN_MERCHANT, categoryId: categoryByPath(path).id, confidence: 0.6, descriptor };
    const fallback = amount > 0 ? 'income.other' : UNCATEGORISED;
    return { merchantId: UNKNOWN_MERCHANT, categoryId: categoryByPath(fallback).id, confidence: 0.2, descriptor };
  }
}
