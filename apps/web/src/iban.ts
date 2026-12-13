/** IBAN helpers for the screens. The server checks every IBAN again. */

/** The check digits of a country and account part, by the mod 97 rule of ISO 13616. */
export function checkDigits(country: string, bban: string): string {
  const digits = (bban + country + '00').toUpperCase().replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
  let rest = 0;
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  return String(98 - rest).padStart(2, '0');
}

/**
 * A made-up but valid Dutch IBAN, to try things without a real account number. The bank code
 * DEMO marks it as example data: no real bank has it, so no money can ever go there.
 */
export function sampleIban(): string {
  const account = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b % 10).join('');
  const bban = `DEMO${account}`;
  return `NL${checkDigits('NL', bban)}${bban}`.replace(/(.{4})(?=.)/g, '$1 ');
}
