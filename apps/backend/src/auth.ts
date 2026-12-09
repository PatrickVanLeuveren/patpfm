import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';

const secret = config.sessionSecret || randomBytes(32).toString('hex');
export const password = config.appPassword || randomBytes(9).toString('base64url');
export const passwordWasGenerated = !config.appPassword;
const MAX_AGE = 30 * 24 * 3600;

const sign = (v: string) => createHmac('sha256', secret).update(v).digest('base64url');
const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export const checkPassword = (p: unknown) => typeof p === 'string' && same(sign(p), sign(password));
export const checkToken = (t: string | undefined) => !!config.ingestToken && !!t && same(sign(t), sign(config.ingestToken));

/** Passwords of added users are stored as a salted scrypt hash: "salt:hash". */
export function hashPassword(p: string) {
  const salt = randomBytes(16);
  return `${salt.toString('base64url')}:${scryptSync(p, salt, 32).toString('base64url')}`;
}
export function verifyPassword(p: unknown, stored: string | null) {
  if (typeof p !== 'string' || !stored) return false;
  const [salt, hash] = stored.split(':');
  const want = Buffer.from(hash ?? '', 'base64url');
  return want.length === 32 && timingSafeEqual(scryptSync(p, Buffer.from(salt, 'base64url'), 32), want);
}

export function issueSession(userId: string) {
  const body = `${userId}.${Math.floor(Date.now() / 1000) + MAX_AGE}`;
  return { value: `${body}.${sign(body)}`, maxAge: MAX_AGE };
}

export function readSession(cookie: string | undefined): string | null {
  if (!cookie) return null;
  const [userId, exp, mac] = cookie.split('.');
  if (!userId || !exp || !mac || !same(mac, sign(`${userId}.${exp}`))) return null;
  return Number(exp) > Date.now() / 1000 ? userId : null;
}

// Slows down password guessing: five attempts per address per quarter of an hour.
const attempts = new Map<string, { n: number; until: number }>();
export function tooManyAttempts(ip: string) {
  const a = attempts.get(ip);
  if (a && a.until < Date.now()) attempts.delete(ip);
  return (attempts.get(ip)?.n ?? 0) >= 5;
}
export function recordFailure(ip: string) {
  const a = attempts.get(ip) ?? { n: 0, until: Date.now() + 15 * 60_000 };
  a.n++;
  attempts.set(ip, a);
}
