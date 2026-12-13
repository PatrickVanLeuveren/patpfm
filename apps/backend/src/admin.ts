/**
 * Management endpoints: your own accounts, the users of this installation (administrators only),
 * and which calculation results are shown on which screen.
 */
import { link } from './merchants.js';

export const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
export const ACCOUNT_TYPES = ['current', 'savings', 'credit_card', 'cash', 'other'];
/** Screens a calculation result can be pinned to. */
export const SLOTS: Record<string, string> = { 'home.tiles': 'Home', 'insights.tiles': 'Insights', 'outlook.tiles': 'Outlook' };

/**
 * Where an account is held, its brand and its logo. Each field only when sent; an empty text clears it.
 * An account at another bank (PSD2) is shown under its brand name, an internal one under the user's alias.
 */
export function accountExtras(b: { source?: unknown; brandName?: unknown; logoUrl?: unknown }): { source?: string; brandName?: string | null; logoUrl?: string | null } | { error: string } {
  const out: { source?: string; brandName?: string | null; logoUrl?: string | null } = {};
  if (b.source !== undefined) { if (b.source !== 'internal' && b.source !== 'psd2') return { error: 'Choose where the account is held: here (internal) or at another bank (psd2)' }; out.source = b.source; }
  if (b.brandName !== undefined) {
    if (typeof b.brandName !== 'string' || b.brandName.trim().length > 60) return { error: 'The brand name is 60 characters at most' };
    out.brandName = b.brandName.trim() || null;
  }
  if (b.logoUrl !== undefined) {
    if (b.logoUrl !== '' && b.logoUrl !== null && !link(b.logoUrl)) return { error: 'The logo must be an https address' };
    out.logoUrl = (b.logoUrl as string | null) || null;
  }
  return out;
}

