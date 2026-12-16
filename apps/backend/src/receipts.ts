/**
 * A photo of the receipt with a payment: for a warranty, a return, or to know later what it was.
 * One photo per transaction, kept in the database with the user's other data. The web app makes
 * it smaller before sending, so a photo is a few hundred kilobytes.
 *
 * Only a picture is taken: JPEG, PNG or WebP, recognised by its first bytes and not by what the
 * sender calls it, and given back as a `data:` address with that same type, so nothing a browser
 * would run (an SVG, a page) can be stored as a receipt.
 */
import type { Client } from './db.js';
import { t } from './i18n.js';

export const RECEIPT_MAX_BYTES = 800 * 1024;
export const RECEIPT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type ReceiptType = (typeof RECEIPT_TYPES)[number];

export class ReceiptError extends Error {}

const starts = (b: Buffer, bytes: number[], at = 0) => bytes.every((v, i) => b[at + i] === v);
/** What the bytes are, whatever they are called. */
export function pictureType(b: Buffer): ReceiptType | null {
  if (starts(b, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (starts(b, [0x52, 0x49, 0x46, 0x46]) && starts(b, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  return null;
}

/** Pure: the picture in a `data:` address, checked. */
export function readPicture(address: string): { type: ReceiptType; bytes: Buffer } {
  const m = /^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/]+={0,2})$/.exec(address);
  if (!m) throw new ReceiptError(t('Send the photo as a picture (JPEG, PNG or WebP)'));
  const bytes = Buffer.from(m[1], 'base64');
  if (bytes.length > RECEIPT_MAX_BYTES)
    throw new ReceiptError(t('The photo is too large: at most {kb} KB', { kb: RECEIPT_MAX_BYTES / 1024 }));
  const type = pictureType(bytes);
  if (!type) throw new ReceiptError(t('That is not a photo the app can keep: use JPEG, PNG or WebP'));
  return { type, bytes };
}

export const asAddress = (type: string, bytes: Buffer) => `data:${type};base64,${bytes.toString('base64')}`;

export async function receiptOf(c: Pick<Client, 'query'>, userId: string, transactionId: string) {
  const r = (
    await c.query(
      `SELECT content_type AS type, image, created_at AS "addedAt" FROM transaction_receipt WHERE user_id = $1 AND transaction_id = $2`,
      [userId, transactionId],
    )
  ).rows[0];
  return r
    ? {
        image: asAddress(r.type, r.image as Buffer),
        bytes: (r.image as Buffer).length,
        addedAt: (r.addedAt as Date).toISOString(),
      }
    : null;
}

/** Keeps the photo with the transaction, in place of one that was there. False when the transaction is not this user's. */
export async function keepReceipt(
  c: Pick<Client, 'query'>,
  userId: string,
  transactionId: string,
  p: { type: ReceiptType; bytes: Buffer },
) {
  const r = await c.query(
    `INSERT INTO transaction_receipt (user_id, transaction_id, content_type, image)
     SELECT $1, t.id, $3, $4 FROM transaction t WHERE t.user_id = $1 AND t.id = $2
     ON CONFLICT (user_id, transaction_id) DO UPDATE SET content_type = EXCLUDED.content_type, image = EXCLUDED.image, created_at = now()`,
    [userId, transactionId, p.type, p.bytes],
  );
  return !!r.rowCount;
}

export async function removeReceipt(c: Pick<Client, 'query'>, userId: string, transactionId: string) {
  const r = await c.query(`DELETE FROM transaction_receipt WHERE user_id = $1 AND transaction_id = $2`, [
    userId,
    transactionId,
  ]);
  return !!r.rowCount;
}
