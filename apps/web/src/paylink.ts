import type { NudgeAction } from '@patpfm/api-contract';
import { api } from './api';

/**
 * A link from elsewhere (#pay?from=…&iban=…&name=…&amount=…&desc=…) fills in the Pay form. Kept
 * apart from the Pay page, so that the pages that link to it do not import it.
 */
export const payLink = (p: {
  from?: string;
  iban?: string | null;
  name?: string | null;
  amount?: number;
  desc?: string | null;
}) =>
  `#pay?${new URLSearchParams(Object.entries({ from: p.from, iban: p.iban, name: p.name, amount: p.amount ? String(p.amount) : undefined, desc: p.desc }).filter(([, v]) => v) as [string, string][]).toString()}`;

/**
 * Where a nudge's action goes: Pay filled in with the nudge's own payment (who, how much, from where),
 * or a screen, at a part of it (#pay/scheduled) or an item (#recurring/<id>).
 */
export const nudgeHref = (a: NudgeAction) =>
  a.screen === 'pay' && a.payment
    ? payLink({
        from: a.payment.from,
        iban: a.payment.iban,
        name: a.payment.name,
        amount: a.payment.amount,
        desc: a.payment.description,
      })
    : `#${a.screen}${a.item ? `/${encodeURIComponent(a.item)}` : ''}`;

/** The user followed an action: the nudge counts as acted on. Not waited for: the screen opens at once. */
export const noteActed = (id: string) => void api(`/nudges/${id}/acted`, { method: 'POST' }).catch(() => {});
