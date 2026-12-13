import type { Client } from './db.js';
import { addDays, addMonths, monthStart, nextBankingDay, previousBankingDay, toDate, type Day } from './dates.js';
import { ingest, type IncomingTransaction } from './ledger.js';

export const CURRENT = 'NL00DEMO0000000001';
export const SAVINGS = 'NL00DEMO0000000002';

export function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Two years of plausible household transactions ending today. Deterministic for a given day.
 * It contains the situations the app must handle: variable bills, a price increase,
 * a subscription that stopped, quarterly and yearly payments, and a payment that is overdue.
 */
export function generateDemoTransactions(today: Day): IncomingTransaction[] {
  const r = rng(20261209);
  const start = addMonths(monthStart(today), -24);
  const out: IncomingTransaction[] = [];
  let n = 0;
  const add = (
    date: Day,
    euros: number,
    description: string,
    counterparty?: string,
    counterpartyAccount?: string,
    accountRef = CURRENT,
  ) => {
    if (date < start || date > today) return;
    out.push({
      externalId: `demo-${++n}`,
      accountRef,
      bookingDate: date,
      amount: Math.round(euros * 100),
      description,
      counterpartyName: counterparty ?? null,
      counterpartyAccount: counterpartyAccount ?? null,
    });
  };
  const between = (a: number, b: number) => a + r() * (b - a);
  const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const card = (date: Day, euros: number, name: string) =>
    add(
      date,
      -euros,
      `BEA NR:${Math.floor(between(10000, 99999))} ${date.slice(8)}.${date.slice(5, 7)} ${name} PAS012`,
      name,
    );
  // Collections wait for the next banking day; the salary comes on the banking day before.
  const debit = (date: Day, euros: number, name: string, ref: string) =>
    add(nextBankingDay(date), -euros, `SEPA INCASSO ${name} ${ref}`, name);

  // Fixed monthly items
  for (let m = start, i = 0; m <= today; m = addMonths(m, 1), i++) {
    const day = (d: number, jitter = 0) => addDays(m, d - 1 + Math.round(between(-jitter, jitter)));
    const month = toDate(m).getUTCMonth();
    const year2 = i >= 12;
    add(previousBankingDay(day(24)), year2 ? 3280 : 3150, `SALARIS ${m.slice(0, 7)} EMPLOYER BV`, 'EMPLOYER BV');
    if (month === 4) add(previousBankingDay(day(24)), 2450, 'VAKANTIEGELD EMPLOYER BV', 'EMPLOYER BV');
    debit(day(1), year2 ? 1012.5 : 975, 'WOONSTAD HUUR', `KLANT 44812`);
    const winter = [10, 11, 0, 1, 2].includes(month);
    debit(day(27, 1), Math.round(between(winter ? 165 : 95, winter ? 215 : 130)), 'NOORDENERGIE', 'TERMIJN');
    debit(day(15), 21.4, 'WATERNET REGIO', 'TERMIJNBEDRAG');
    debit(day(3), 47.5, 'GLASNET', 'INTERNET EN TV');
    debit(day(18, 1), between(24, 31), 'MOBITEL', 'ABONNEMENT');
    debit(day(28), year2 ? 152.8 : 144.95, 'ZORGZEKER', 'PREMIE');
    debit(day(2), 68.3, 'AUTOPOLIS DIRECT', 'POLIS 77120');
    debit(day(25), 189, 'KREDIETBANK', 'LENING 5521');
    debit(day(12), i >= 20 ? 13.99 : 11.99, 'STREAMMAX', 'ABO'); // price increase four months ago
    debit(day(7), 10.99, 'MUSICBOX', 'PREMIUM');
    if (i < 18) debit(day(20), 2.99, 'CLOUDDRIVE', '200GB'); // stopped half a year ago
    // The gym payment of the current month has not arrived: it shows up as overdue, then missed.
    if (day(5) <= addDays(today, -10) || monthStart(today) !== m) debit(day(5), 29.95, 'FITPOINT', 'LIDMAATSCHAP');
    add(day(26), -150, 'OVERBOEKING SPAARREKENING', 'EIGEN REKENING', SAVINGS);
    add(day(26), 150, 'OVERBOEKING VAN BETAALREKENING', 'EIGEN REKENING', CURRENT, SAVINGS);
    if ([2, 5, 8, 11].includes(month)) add(day(20), 291.5, 'KINDERBIJSLAG KWARTAAL', 'KINDERBIJSLAG');
    if ([0, 3, 6, 9].includes(month)) debit(day(14), 118, 'MOTORRIJTUIGENBELASTING', 'KENTEKEN XX-123-Y');
    if (month === 1) debit(day(26), year2 ? 412 : 389, 'GEMEENTE BELASTINGEN', 'AANSLAG');
    if (month === 6) card(day(8), between(900, 1300), 'REISBUREAU ZON');
    if (month === 8 && i > 12) card(day(17), 412.35, 'GARAGE VAN DIJK');
  }

  // Day-to-day spending
  for (let d = start; d <= today; d = addDays(d, 1)) {
    const dow = toDate(d).getUTCDay();
    const december = d.slice(5, 7) === '12';
    if (dow === 6 || (dow === 3 && r() < 0.7))
      card(
        d,
        between(dow === 6 ? 62 : 22, dow === 6 ? 118 : 48),
        pick(['SUPERMARKT PLEIN', 'SUPERMARKT PLEIN', 'BUDGET FOODS', 'VERSE MARKT']),
      );
    if (r() < 0.16) card(d, between(6, 24), pick(['SM PLEIN', 'VERSE MARKT']));
    if (r() < 0.22 && dow >= 1 && dow <= 5) card(d, between(3.2, 7.8), 'KOFFIEHUIS NOORD');
    if ((dow === 5 || dow === 6) && r() < 0.3) card(d, between(38, 92), pick(['REST DE KADE', 'PIZZERIA NAPOLI']));
    if (r() < 0.1)
      add(d, -between(18, 36), `IDEAL BEZORGD ETEN ${Math.floor(between(100000, 999999))}`, 'BEZORGD ETEN');
    if (r() < 0.085) card(d, between(48, 78), 'TANKPUNT');
    if (r() < 0.05) card(d, between(2.5, 9), 'PARKEERSERVICE');
    if (r() < 0.04) card(d, between(4, 19), 'OV REIZEN');
    if (r() < (december ? 0.1 : 0.035)) card(d, between(28, 140), 'MODEHUIS LENTE');
    if (r() < (december ? 0.14 : 0.05))
      add(d, -between(12, 85), `IDEAL WEBWINKEL KADO ${Math.floor(between(100000, 999999))}`, 'WEBWINKEL KADO');
    if (r() < 0.012) card(d, between(45, 380), 'ELEKTROWERELD');
    if (r() < 0.03) card(d, between(9, 32), 'BOEKHANDEL PAGINA');
    if (r() < 0.04) card(d, between(6, 28), 'DROGIST DE LINDE');
    if (r() < 0.02) add(d, -pick([20, 50, 50, 100]), 'GELDAUTOMAAT CENTRUM', 'GELDAUTOMAAT');
    if (r() < 0.012)
      add(
        d,
        -between(8, 60),
        `BETAALVERZOEK ${pick(['J JANSEN', 'M DE VRIES', 'S BAKKER'])}`,
        null as unknown as string,
      );
    if (r() < 0.006) add(d, between(10, 75), `BETAALVERZOEK ONTVANGEN ${pick(['J JANSEN', 'M DE VRIES'])}`);
  }
  return out.sort((a, b) => a.bookingDate.localeCompare(b.bookingDate));
}

export async function seedDemo(c: Client, today: Day): Promise<string | null> {
  const existing = await c.query(`SELECT id FROM app_user WHERE external_ref = 'demo'`);
  if (existing.rowCount) return null;
  const user = (
    await c.query(
      `INSERT INTO app_user (external_ref, display_name, role) VALUES ('demo', 'Demo household', 'administrator') RETURNING id`,
    )
  ).rows[0].id as string;
  const items = generateDemoTransactions(today);
  // Opening balances chosen so the current account ends at a believable level.
  const flow = (ref: string) => items.filter((i) => i.accountRef === ref).reduce((s, i) => s + i.amount, 0);
  const target = 184_250;
  await c.query(
    `INSERT INTO account (user_id, external_ref, type, currency, name, is_main_income, in_free_to_spend, balance, balance_at, source, brand_name, logo_url, created_at) VALUES
       ($1, $2, 'current', 'EUR', 'Current account', true, true, $4, now(), 'internal', NULL, '/logos/bank-home.svg', now()),
       ($1, $3, 'savings', 'EUR', 'Savings account', false, false, 420000, now(), 'internal', NULL, '/logos/bank-home.svg', now() + interval '1 second'),
       ($1, 'NL00DEMO0000000003', 'current', 'EUR', 'Joint account', false, false, 64210, now(), 'psd2', 'Noordbank', '/logos/bank-noord.svg', now() + interval '2 seconds'),
       ($1, 'NL00DEMO0000000004', 'savings', 'EUR', 'Rainy day', false, false, 250000, now(), 'psd2', 'Spaarhaven', '/logos/bank-spaarhaven.svg', now() + interval '3 seconds'),
       ($1, 'NL00DEMO0000000005', 'credit_card', 'EUR', 'Credit card', false, false, -18450, now(), 'psd2', 'Vista Card', '/logos/bank-vista.svg', now() + interval '4 seconds')`,
    [user, CURRENT, SAVINGS, target - flow(CURRENT)],
  );
  await c.query(
    `UPDATE account SET refreshed_at = now() - CASE external_ref WHEN 'NL00DEMO0000000003' THEN interval '3 hours' WHEN 'NL00DEMO0000000004' THEN interval '1 day' ELSE interval '4 days' END,
            consent_expires_at = now() + CASE external_ref WHEN 'NL00DEMO0000000003' THEN interval '96 days' WHEN 'NL00DEMO0000000004' THEN interval '9 days' ELSE interval '-2 days' END
     WHERE user_id = $1 AND source = 'psd2'`,
    [user],
  );
  await c.query(`INSERT INTO budget_settings (user_id, safety_buffer) VALUES ($1, 10000)`, [user]);
  await ingest(c, user, items, { source: 'demo', historical: true });
  return user;
}
