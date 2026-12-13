/**
 * "Your month in moments": the categories Insights can show with a photo, with what was spent on
 * them in the period. Only the booked amount and the number of payments: no claims about visits,
 * people or products. The photo itself is chosen by the app from the path.
 */

/** The categories with a photo, by path. A category counts with everything below it. */
export const MOMENT_PATHS = [
  'living.groceries',
  'leisure.eating_out.restaurants',
  'leisure.eating_out.takeaway',
  'leisure.eating_out.coffee',
  'leisure.going_out',
  'leisure.hobbies',
  'transport.public',
  'transport.bike',
];
/** At most this many, the largest first. */
export const MOMENTS_SHOWN = 3;
/** Shown whenever something was spent on it, also when it is not among the largest: then as one more. */
export const MOMENT_ALWAYS = 'transport.bike';

export interface MomentCategory {
  id: string;
  path: string;
  level: number;
  name: string;
}
/** Spending summed per level-2 and level-3 ancestor (null when the category is not that deep). */
export interface MomentRow {
  l2: string | null;
  l3: string | null;
  amount: number | string;
  count: number;
}
export interface Moment {
  id: string;
  path: string;
  name: string;
  amount: number;
  count: number;
}

export function pickMoments(categories: MomentCategory[], rows: MomentRow[]): Moment[] {
  const spent = categories
    .map((c) => {
      const mine = rows.filter((r) => (c.level === 2 ? r.l2 : c.level === 3 ? r.l3 : null) === c.id);
      return {
        id: c.id,
        path: c.path,
        name: c.name,
        amount: mine.reduce((s, r) => s + Number(r.amount), 0),
        count: mine.reduce((s, r) => s + r.count, 0),
      };
    })
    .filter((m) => m.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.path.localeCompare(b.path));
  const shown = spent.slice(0, MOMENTS_SHOWN);
  const always = spent.slice(MOMENTS_SHOWN).find((m) => m.path === MOMENT_ALWAYS);
  return always ? [...shown, always] : shown;
}
