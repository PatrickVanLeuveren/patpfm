/** The days money moves until the next income, and the balance day by day: pure, for the outlook and Home. */
import { addDays, type Day } from './dates.js';

export interface MoneyDay {
  date: Day;
  total: number;
  items: { name: string; amount: number }[];
}
/**
 * The days until the next income on which money goes out (`out`) or comes in (`in`), for the
 * per-day strip: the same payments and incomes that free to spend counts as *Bills on the way*
 * and *Still coming in*. Shares others pay back are left out, as free to spend waits for them.
 * One that is late but still expected counts on today. Amounts are positive.
 */
export function moneyDays(
  items: { date: Day; amount: number; status: string; source?: string | null; name: string }[],
  today: Day,
  end: Day,
  way: 'out' | 'in',
): MoneyDay[] {
  const by = new Map<Day, MoneyDay>();
  for (const i of items) {
    if (
      i.status !== 'expected' ||
      (way === 'out' ? i.amount >= 0 : i.amount <= 0) ||
      i.source === 'payment_request' ||
      i.date >= end
    )
      continue;
    const date = i.date < today ? today : i.date,
      amount = Math.abs(i.amount);
    const d = by.get(date) ?? { date, total: 0, items: [] };
    d.total += amount;
    d.items.push({ name: i.name, amount });
    by.set(date, d);
  }
  return [...by.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => ({ ...d, items: d.items.sort((a, b) => b.amount - a.amount) }));
}

/** Day-by-day balance for the outlook chart: expected items on their date, day-to-day spending every day. */
export function projectBalance(
  today: Day,
  balance: number,
  items: { date: Day; amount: number; status: string }[],
  perDay: number,
  days: number,
) {
  const out: { date: Day; balance: number }[] = [];
  let b = balance;
  for (let i = 0; i <= days; i++) {
    const d = addDays(today, i);
    for (const it of items) if (it.status === 'expected' && (it.date === d || (i === 0 && it.date < d))) b += it.amount;
    if (i > 0) b -= perDay;
    out.push({ date: d, balance: b });
  }
  return out;
}
