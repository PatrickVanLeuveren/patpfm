/**
 * A payment divided over categories: one supermarket receipt that is partly groceries and partly
 * household, or a cash withdrawal of which €20 went to groceries and €15 to going out. A part is an
 * amount of the payment with a category of its own; what is not given a part stays under the
 * payment's own category. The payment itself does not change: its amount, account and day are the
 * bank's. Only where its money is counted changes, in the rollups (`applyRollup` in ledger.ts) and
 * in `spend_slice` for what reads the ledger.
 *
 * Next to a split over people (shares.ts): what others pay back is not yours to divide, so the
 * parts fit in what is left after the shares.
 */
import type { Client } from './db.js';
import { t } from './i18n.js';
import { applyRollup } from './ledger.js';
import { categoryById, categoryIcon, categoryLabel } from './reference.js';
import { isUuid } from './values.js';

export interface Part {
  categoryId: string;
  amount: number;
  note: string | null;
}
export const MAX_PARTS = 10;

export class PartsError extends Error {
  constructor(
    message: string,
    public field = 'parts',
  ) {
    super(message);
  }
}

/** Pure: the parts as asked for, checked against what of the payment is the user's own. */
export function readParts(
  parts: { categoryId: string; amount: number; note?: string | null }[],
  own: number,
  ownCategory: string,
  kindOf: (categoryId: string) => string | undefined = (id) => (isUuid(id) ? categoryById(id)?.kind : undefined),
): Part[] {
  if (parts.length > MAX_PARTS)
    throw new PartsError(t('A payment can be divided in at most {max} parts', { max: MAX_PARTS }));
  const seen = new Set<string>();
  const out = parts.map((p) => {
    const kind = kindOf(p.categoryId);
    if (!kind) throw new PartsError(t('Choose a category for every part'));
    if (kind !== 'expense') throw new PartsError(t('A part of a payment is spending: choose a spending category'));
    if (p.categoryId === ownCategory)
      throw new PartsError(t('What you give no part stays in the category of the payment itself: leave that one out'));
    if (seen.has(p.categoryId)) throw new PartsError(t('Each category once: add the amounts together'));
    seen.add(p.categoryId);
    if (!Number.isInteger(p.amount) || p.amount <= 0) throw new PartsError(t('Fill in an amount for every part'));
    return { categoryId: p.categoryId, amount: p.amount, note: p.note?.trim().slice(0, 80) || null };
  });
  const total = out.reduce((a, p) => a + p.amount, 0);
  if (total > own) throw new PartsError(t('The parts are together more than the payment'));
  return out;
}

export async function partsOf(c: Pick<Client, 'query'>, userId: string, transactionId: string) {
  const { rows } = await c.query(
    `SELECT category_id AS "categoryId", amount::float8 AS amount, note FROM transaction_part
     WHERE user_id = $1 AND transaction_id = $2 ORDER BY amount DESC, category_id`,
    [userId, transactionId],
  );
  return rows.map((r) => ({
    categoryId: r.categoryId as string,
    category: categoryLabel(r.categoryId),
    icon: categoryIcon(r.categoryId),
    amount: Number(r.amount),
    note: r.note as string | null,
  }));
}

/** Replaces the parts of a payment and moves the rollups with it. An empty list makes it whole again. */
export async function setParts(c: Client, userId: string, of: { id: string; date: string }, parts: Part[]) {
  await applyRollup(c, userId, [of.id], -1);
  await c.query(`DELETE FROM transaction_part WHERE user_id = $1 AND transaction_id = $2`, [userId, of.id]);
  for (const p of parts)
    await c.query(
      `INSERT INTO transaction_part (user_id, transaction_id, booking_date, category_id, amount, note) VALUES ($1,$2,$3,$4,$5,$6)`,
      [userId, of.id, of.date, p.categoryId, p.amount, p.note],
    );
  await c.query(`UPDATE transaction SET split_out = $3, updated_at = now() WHERE user_id = $1 AND id = $2`, [
    userId,
    of.id,
    parts.reduce((a, p) => a + p.amount, 0),
  ]);
  await applyRollup(c, userId, [of.id], 1);
  await c.query(`DELETE FROM spend_daily WHERE user_id = $1 AND txn_count = 0`, [userId]);
  await c.query(`DELETE FROM spend_monthly WHERE user_id = $1 AND txn_count = 0`, [userId]);
  await c.query(`UPDATE app_user SET data_version = data_version + 1 WHERE id = $1`, [userId]);
}
