import type { ReactNode } from 'react';

/**
 * Illustrations: one per kind of nudge, and one for each screen that has nothing to show yet.
 * They support a title or a sentence next to them, so they carry no text of their own (empty alt).
 * The files are in public/images/illustrations; they keep their own colours in every theme and sit
 * on a neutral tile, so they also look right outside the violet theme and in dark mode.
 */
export type ArtName = 'nudges' | 'nudge-payday' | 'nudge-bill-due' | 'nudge-buffer' | 'nudge-payment-issue' | 'nudge-goal-milestone'
  | 'nudge-subscription-change' | 'recurring-bills' | 'policy' | 'outlook' | 'savings-goals' | 'spending-insights';

/** The picture for the event a nudge came from. Everything without a picture of its own gets the bell. */
const NUDGE_ART: Record<string, ArtName> = {
  income_received: 'nudge-payday',
  scheduled_payment_soon: 'nudge-bill-due',
  bill_not_covered: 'nudge-buffer',
  payment_missed: 'nudge-payment-issue', transfer_failed: 'nudge-payment-issue', scheduled_payment_failed: 'nudge-payment-issue',
  goal_milestone: 'nudge-goal-milestone', goal_checked: 'nudge-goal-milestone',
  price_increased: 'nudge-subscription-change',
  pattern_ending: 'recurring-bills',
  insurance_renewal: 'policy', insurance_health_switch: 'policy',
};
export const nudgeArt = (event?: string | null): ArtName => (event && NUDGE_ART[event]) || 'nudges';

export function Art({ name, className = '' }: { name: ArtName; className?: string }) {
  return <span className={`art ${className}`}><img src={`/images/illustrations/${name}.webp`} alt="" width={256} height={256} loading="lazy" decoding="async" /></span>;
}

/** A screen or list with nothing in it yet: the picture next to the sentence that says so. */
export function Empty({ art, children }: { art: ArtName; children: ReactNode }) {
  return <div className="empty"><Art name={art} /><p className="muted">{children}</p></div>;
}
