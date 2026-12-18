import type { ReactNode } from 'react';
import { plural, t } from './i18n';

/**
 * Illustrations: one per kind of nudge, and one for each screen that has nothing to show yet.
 * They support a title or a sentence next to them, so they carry no text of their own (empty alt).
 * The files are in public/images/illustrations; they keep their own colours in every theme and sit
 * on a neutral tile, so they also look right outside the violet theme and in dark mode.
 */
export type ArtName =
  | 'nudges'
  | 'nudge-payday'
  | 'nudge-bill-due'
  | 'nudge-buffer'
  | 'nudge-payment-issue'
  | 'nudge-goal-milestone'
  | 'nudge-subscription-change'
  | 'recurring-bills'
  | 'policy'
  | 'outlook'
  | 'savings-goals'
  | 'spending-insights'
  | 'round-ups';

/** The picture for the event a nudge came from. Everything without a picture of its own gets the bell. */
const NUDGE_ART: Record<string, ArtName> = {
  income_received: 'nudge-payday',
  scheduled_payment_soon: 'nudge-bill-due',
  bill_not_covered: 'nudge-buffer',
  payment_missed: 'nudge-payment-issue',
  transfer_failed: 'nudge-payment-issue',
  transfer_delayed: 'nudge-payment-issue',
  scheduled_payment_failed: 'nudge-payment-issue',
  goal_milestone: 'nudge-goal-milestone',
  goal_checked: 'nudge-goal-milestone',
  price_increased: 'nudge-subscription-change',
  trial_ending: 'nudge-subscription-change',
  cancelled_still_paid: 'nudge-subscription-change',
  pattern_ending: 'recurring-bills',
  insurance_renewal: 'policy',
  insurance_health_switch: 'policy',
};
export const nudgeArt = (event?: string | null): ArtName => (event && NUDGE_ART[event]) || 'nudges';

/**
 * The picture for a widget at the top of a screen, by its measure. Widgets that can show on the same
 * screen get different pictures. Widgets made from your own calculations get the bell.
 */
const MEASURE_ART: Record<string, ArtName> = {
  financial_month_review: 'recurring-bills',
  low_balance_ahead: 'nudge-buffer',
  spending_pace: 'outlook',
  savings_rate_low: 'savings-goals',
  goals_underfunded: 'nudge-goal-milestone',
  sweep_spare: 'savings-goals',
  round_ups: 'round-ups',
  short_ahead: 'nudge-payment-issue',
  budget_fast: 'spending-insights',
  windfall: 'nudge-payday',
};
export const measureArt = (key: string): ArtName => MEASURE_ART[key] ?? 'nudges';

export function Art({ name, className = '' }: { name: ArtName; className?: string }) {
  return (
    <span className={`art ${className}`}>
      <img src={`/images/illustrations/${name}.webp`} alt="" width={256} height={256} loading="lazy" decoding="async" />
    </span>
  );
}

/** A screen or list with nothing in it yet: the picture next to the sentence that says so. */
export function Empty({ art, children }: { art: ArtName; children: ReactNode }) {
  return (
    <div className="empty">
      <Art name={art} />
      <p className="muted">{children}</p>
    </div>
  );
}

/** The photo for each category in "Your month in moments", by the category's path (see moments.ts in the backend). */
const MOMENT_PHOTO: Record<string, string> = {
  'living.groceries': 'moments/groceries',
  'leisure.eating_out.restaurants': 'moments/restaurants',
  'leisure.eating_out.takeaway': 'moments/takeaway',
  'leisure.eating_out.coffee': 'moments/coffee',
  'leisure.going_out': 'moments/going-out',
  'leisure.hobbies': 'moments/sport',
  'transport.public': 'moments/train',
  'transport.bike': 'products/bike',
};

export interface Moment {
  id: string;
  path: string;
  name: string;
  amount: number;
  count: number;
}

/**
 * Your month in moments: the largest three categories with a photo, and the bike whenever it was paid for, with the booked amount and the number of payments.
 * A tile opens the transactions behind it. The text stays outside the photo.
 */
export function Moments({
  items,
  period,
  picked,
  money,
  onPick,
}: {
  items: Moment[];
  period: string;
  picked?: string;
  money: (v: number) => string;
  onPick: (m: Moment) => void;
}) {
  const shown = items.filter((m) => MOMENT_PHOTO[m.path]);
  if (!shown.length) return null;
  return (
    <section className="card" data-moments>
      <h2>{t('Your month in moments')}</h2>
      <p className="muted small">{t('{period} · booked payments', { period })}</p>
      <div className="moments">
        {shown.map((m) => (
          <button
            key={m.id}
            className={`moment ${picked === m.id ? 'on' : ''}`}
            onClick={() => onPick(m)}
            title={t('Show the {category} payments', { category: m.name.toLowerCase() })}
          >
            <img
              src={`/images/${MOMENT_PHOTO[m.path]}.webp`}
              alt=""
              width={512}
              height={512}
              loading="lazy"
              decoding="async"
            />
            <b>{m.name}</b>
            <span>
              {money(m.amount)} · <span className="nowrap">{plural(m.count, '{n} payment', '{n} payments')}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** The photo for each example household, by the prototype's key (see prototypes.ts in the backend). Made-up people. */
const HOUSEHOLD_PHOTO = new Set([
  'student_home',
  'working_home',
  'student_room',
  'starter_shared',
  'couple_renting',
  'family_baby',
  'single_saver',
]);
export const householdPhoto = (key: string) => (HOUSEHOLD_PHOTO.has(key) ? `/images/profiles/${key}.webp` : null);

/**
 * A photo beside a card about something in the user's own life, such as their bike. Photos of people
 * and real moments, not of products: a still life of a house key or a calculator looks like a bank's
 * brochure, so the questions about a mortgage or an investment plan keep their emoji.
 */
export function ProductPhoto({ name }: { name: 'bike' }) {
  return (
    <img
      className="ask-photo"
      src={`/images/products/${name}.webp`}
      alt=""
      width={512}
      height={512}
      loading="lazy"
      decoding="async"
    />
  );
}
