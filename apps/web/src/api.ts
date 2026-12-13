export class Unauthorized extends Error {}

export async function api<T = any>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const r = await fetch(`/api${path}`, {
    method: init?.method ?? 'GET',
    headers: init?.body ? { 'content-type': 'application/json' } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
    credentials: 'same-origin',
  });
  if (r.status === 401 && path !== '/login') throw new Unauthorized();
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error ?? `Request failed (${r.status})`), { field: data.field as string | undefined, status: r.status });
  return data as T;
}

const eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });
const eur0 = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
export const money = (cents: number) => eur.format(cents / 100);
export const money0 = (cents: number) => eur0.format(cents / 100);
const d = (s: string) => new Date(s + 'T00:00:00Z');
export const day = (s: string) => d(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const dayLong = (s: string) => d(s).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
export const month = (s: string) => d(s).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
export const monthYear = (s: string) => d(s).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const iso = (x: Date) => x.toISOString().slice(0, 10);
export function change(now: number, before: number): { text: string; up: boolean } | null {
  if (!before) return null;
  const p = Math.round(((now - before) / before) * 100);
  return { text: `${p > 0 ? '+' : ''}${p}%`, up: p > 0 };
}

/**
 * The categories to pick for a transaction: the ones without subcategories, plus the one it has now
 * when that is a parent (such as Housing, above Rent and Mortgage), so the list can show it and the
 * row is not moved to another category without the user choosing one.
 */
export const categoryChoices = <T extends { id: string; parentId?: string | null }>(cats: T[] | undefined, current?: string | null) =>
  (cats ?? []).filter((c) => c.id === current || !cats!.some((x) => x.parentId === c.id));
