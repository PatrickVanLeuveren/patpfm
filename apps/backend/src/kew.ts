/**
 * The tax rules for the blocked savings of a savings mortgage taken out before 2013: a kapitaalverzekering
 * eigen woning (KEW, at an insurer), a spaarrekening eigen woning (SEW, at a bank) or a beleggingsrecht
 * eigen woning (BEW, investing). They share the same rules (Belastingdienst, Fiscale informatie 2026,
 * chapter 11): nothing is taxed while it builds up, and the payout that repays the mortgage is exempt up to
 * an amount per person, once in a lifetime, if the premiums were paid every year, the highest yearly premium
 * was at most ten times the lowest, and the whole payout repays the eigenwoningschuld. Above the exemption,
 * only the accrued interest in the part above it is taxed in box 1. The app shows these facts; it does not
 * fill in a tax return or give tax advice.
 */
import { addMonths, diffDays, type Day } from './dates.js';
import { isDay, money0 } from './values.js';
import { locale } from './language.js';
import { t } from './i18n.js';

export const KEW_PRODUCTS = ['kew', 'sew', 'bew'] as const;
export type KewProduct = (typeof KEW_PRODUCTS)[number];

/** The exemption per person by the year of the payout, in cents. It rises with inflation each year. */
export const KEW_EXEMPTION: Record<number, number> = { 2024: 202_000_00, 2025: 204_000_00, 2026: 207_500_00 };
const KNOWN = Math.max(...Object.keys(KEW_EXEMPTION).map(Number));
/** The exemption for a year: the published amount, or the latest one known for a later year (it will be a little higher by then). */
export const exemptionFor = (year: number) => KEW_EXEMPTION[Math.min(Math.max(year, 2024), KNOWN)];

export interface SavingsTax {
  /** KEW (insurer), SEW (bank) or BEW (investing). */
  product: KewProduct;
  /** The day the policy or account started: before 2013, or a continuation of one from then. */
  startedOn: Day;
  /** Both fiscal partners are beneficiaries of the payout: an exemption each. */
  partner: boolean;
  /** Premiums paid so far, from the provider's yearly statement, in cents (optional). */
  premiumsPaid: number | null;
  /** Exemption already used for an earlier payout, in cents (both together with a partner). */
  exemptionUsed: number;
}

export class TaxError extends Error {
  constructor(
    message: string,
    public field: string,
  ) {
    super(message);
  }
}

/** Reads the tax facts of the savings part; null when left out. Each wrong one gives an error naming its field. */
export function readSavingsTax(v: unknown, today: Day): SavingsTax | null {
  if (v == null) return null;
  const f = v as Record<string, unknown>;
  if (!KEW_PRODUCTS.includes(f.product as KewProduct))
    throw new TaxError(t('Pick KEW, SEW or BEW'), 'savings.tax.product');
  if (!isDay(f.startedOn) || f.startedOn > today || f.startedOn < '1970-01-01')
    throw new TaxError(t('Fill in the day it started, as on the policy or the account'), 'savings.tax.startedOn');
  const paid = f.premiumsPaid == null || f.premiumsPaid === '' ? null : f.premiumsPaid;
  if (paid !== null && (!Number.isInteger(paid) || (paid as number) < 0 || (paid as number) > 5_000_000_000))
    throw new TaxError(t('Premiums paid is an amount in whole cents'), 'savings.tax.premiumsPaid');
  const used = f.exemptionUsed == null || f.exemptionUsed === '' ? 0 : f.exemptionUsed;
  const most = exemptionFor(Number(today.slice(0, 4))) * (f.partner ? 2 : 1);
  if (!Number.isInteger(used) || (used as number) < 0 || (used as number) > most)
    throw new TaxError(
      t('Exemption used before is an amount in whole cents, up to the exemption of {amount}', { amount: money0(most) }),
      'savings.tax.exemptionUsed',
    );
  return {
    product: f.product as KewProduct,
    startedOn: f.startedOn,
    partner: !!f.partner,
    premiumsPaid: paid as number | null,
    exemptionUsed: used as number,
  };
}

export interface TaxCondition {
  key: 'started' | 'yearly' | 'band' | 'repays';
  ok: boolean | null;
  text: string;
}
export interface KewView {
  product: KewProduct;
  startedOn: Day;
  partner: boolean;
  /** Before 2013: it can be a KEW, SEW or BEW at all. */
  eligible: boolean;
  /** The year of the payout and the exemption for it (per person × persons, less what was used), and that exemption capped at what the payout repays. */
  year: number;
  exemptionKnown: boolean;
  exemption: number;
  available: number;
  /** What the savings pay out at the target date and what of it repays the loan. */
  payout: number;
  repays: number;
  /** All premiums by then (paid so far plus the deposits still to come), and the accrued interest in the payout; null without premiums paid. */
  premiums: number | null;
  interest: number | null;
  /** The accrued interest that is taxed in box 1, by the Belastingdienst's formula; null when it cannot be worked out. */
  taxable: number | null;
  /** The payout is within the exemption: nothing is taxed. */
  taxFree: boolean;
  conditions: TaxCondition[];
}

/**
 * The tax at the payout of the savings: the exemption, and the accrued interest above it.
 * Above the exemption: (payout − exemption) / payout × (payout − premiums). Without the exemption: payout − premiums.
 */
const ROUNDING = 1000_00;

export function kewView(
  tax: SavingsTax,
  sv: { projected: number; paysOff: number; deposit: number; monthsToTarget: number; targetDate: Day },
): KewView {
  const year = Number(sv.targetDate.slice(0, 4));
  const eligible = tax.startedOn < '2013-01-01';
  const exemption = Math.max(0, exemptionFor(year) * (tax.partner ? 2 : 1) - tax.exemptionUsed);
  // A savings mortgage is set up so the savings equal the loan at the target date: a projection up to €1,000 over it
  // is the rounding of the monthly deposit, so the payout is taken as the loan. A larger surplus is real and is paid out.
  const surplus = sv.projected - sv.paysOff,
    rounding = surplus > 0 && surplus <= ROUNDING;
  const payout = rounding ? sv.paysOff : sv.projected,
    repays = sv.paysOff;
  const available = eligible ? Math.min(exemption, repays) : 0;
  const premiums = tax.premiumsPaid === null ? null : tax.premiumsPaid + sv.deposit * sv.monthsToTarget;
  const interest = premiums === null ? null : Math.max(0, payout - premiums);
  const above = Math.max(0, payout - available);
  const taxable = above === 0 ? 0 : interest === null || payout === 0 ? null : Math.round((above / payout) * interest);
  const years = diffDays(sv.targetDate, tax.startedOn) / 365.25;
  const conditions: TaxCondition[] = [
    {
      key: 'started',
      ok: eligible,
      text: eligible
        ? t('Started on {date}, before 2013', { date: long(tax.startedOn) })
        : t('Started on {date}: since 2013 no new {product} can be taken out, so this savings counts in box 3', {
            date: long(tax.startedOn),
            product: tax.product.toUpperCase(),
          }),
    },
    {
      key: 'yearly',
      ok: null,
      text: t(
        sv.deposit > 0
          ? 'Premiums paid every year until the payout: {years} years in all. Your bank shows the deposit every month; the years before are on your yearly statement'
          : 'Premiums paid every year until the payout: {years} years in all. Your bank shows no deposit now; the years before are on your yearly statement',
        { years: Math.round(years) },
      ),
    },
    {
      key: 'band',
      ok: null,
      text: t(
        'The highest premium in a policy year at most 10 times the lowest. Now {amount} a year; your yearly statement shows the highest and the lowest',
        { amount: money0(sv.deposit * 12) },
      ),
    },
    {
      key: 'repays',
      ok: payout <= repays,
      text:
        payout <= repays
          ? rounding
            ? t(
                'The whole payout repays the mortgage (the projection is {amount} over the loan: the rounding of the deposit)',
                { amount: money0(surplus) },
              )
            : t('The whole payout repays the mortgage')
          : t(
              'The payout is {amount} more than the loan it repays: that part is paid out to you and the exemption does not cover it',
              { amount: money0(payout - repays) },
            ),
    },
  ];
  return {
    product: tax.product,
    startedOn: tax.startedOn,
    partner: tax.partner,
    eligible,
    year,
    exemptionKnown: year <= KNOWN,
    exemption,
    available,
    payout,
    repays,
    premiums,
    interest,
    taxable,
    taxFree: eligible && above === 0,
    conditions,
  };
}
const long = (d: Day) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString(locale(), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

/**
 * Example tax facts that fit the savings: a KEW started 30 years before the target date (but before 2013), both partners
 * beneficiaries, and the premiums that a steady deposit would have paid to reach today's savings at its rate.
 */
export function exampleSavingsTax(sv: { balance: number; ratePct: number; targetDate: Day }, today: Day): SavingsTax {
  let startedOn = addMonths(sv.targetDate, -360);
  if (startedOn >= '2013-01-01') startedOn = '2012-12-01' as Day;
  const months = Math.max(1, Math.round(diffDays(today, startedOn) / 30.44)),
    r = sv.ratePct / 1200;
  const premiumsPaid =
    r === 0 ? sv.balance : Math.round((sv.balance * r * months) / ((1 + r) ** months - 1) / 100) * 100;
  return { product: 'kew', startedOn, partner: true, premiumsPaid, exemptionUsed: 0 };
}
