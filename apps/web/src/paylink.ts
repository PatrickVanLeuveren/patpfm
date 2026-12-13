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
