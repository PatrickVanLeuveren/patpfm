/**
 * Example data to start with: six made-up people between 18 and 30, each with their own income
 * and spending behaviour, from living with their parents to a family in their own house.
 * A prototype brings two accounts, two years of transactions ending today, a buffer and goals.
 */
import { randomInt } from 'node:crypto';
import { addDays, addMonths, monthStart, nextBankingDay, previousBankingDay, toDate, type Day } from './dates.js';
import { type Client } from './db.js';
import { ensureGoalExamples, goalStatus } from './goals.js';
import { ingest, type IncomingTransaction } from './ledger.js';
import { rng } from './seed.js';
import { setShared } from './shares.js';
import { examplesFor, type MortgageType } from './mortgage.js';
import type { Home } from './mortgagebook.js';
import { exampleInvestment, investmentView } from './investments.js';
import { exampleInsurance, warnInsurance, type InsuranceFacts } from './insurance.js';
import { exampleLoan, warnLoans, type LoanFacts } from './loans.js';
import { upsertCommitments, type CommitmentInput } from './commitments.js';
import { warnEndingPatterns } from './patterns.js';
import { warnMortgages } from './products.js';
import type { Recompute } from './recompute-types.js';

const MONTHS = 24;
type Range = [number, number];
type Odds = [number, number, number]; // chance per day, from, to (euros)

interface Kit {
  between(a: number, b: number): number;
  pick<T>(xs: T[]): T;
  chance(p: number): boolean;
  /** Money coming in on the current account. */
  inn(date: Day, euros: number, description: string, counterparty: string): void;
  /** A transfer you make yourself. */
  out(date: Day, euros: number, description: string, counterparty: string): void;
  card(date: Day, euros: number, name: string): void;
  /** A direct debit: booked on the next banking day. */
  debit(date: Day, euros: number, name: string, ref: string): void;
  ideal(date: Day, euros: number, name: string): void;
  /** To the savings account; a negative amount takes it back. */
  save(date: Day, euros: number): void;
}
/** `ago` counts months back from the current one: 0 is this month. */
interface MonthCtx {
  m: Day;
  ago: number;
  month: number;
  ym: string;
  day(d: number, jitter?: number): Day;
  payday(d: number): Day;
}
interface DayCtx {
  d: Day;
  dow: number;
  ago: number;
  month: number;
}

/** Day-to-day spending as chances per day. */
interface Habits {
  shop?: Range;
  midweek?: Odds;
  small?: Odds;
  coffee?: number;
  eatOut?: Odds;
  takeaway?: Odds;
  nights?: Odds;
  fuel?: number;
  parking?: number;
  ov?: Odds;
  clothes?: Odds;
  online?: Odds;
  electronics?: number;
  games?: number;
  drugstore?: number;
  cash?: number;
  requests?: number;
  home?: number;
  baby?: Odds;
}

export interface Prototype {
  key: string;
  name: string;
  age: number;
  home: string;
  summary: string;
  /** In cents: the lowest point the current account reached in these two years, the savings balance today, and the buffer. */
  low: number;
  savings: number;
  buffer: number;
  goals: [
    name: string,
    category: string | null,
    target: number,
    balance: number,
    startedDaysAgo: number,
    dueInDays: number,
  ][];
  monthly(k: Kit, m: MonthCtx): void;
  habits(d: DayCtx): Habits;
  /** Recent card payments split with others, and the repayments that already came in. */
  splits?: SplitSample[];
  /** Products behind a recurring payment, filled in with example figures: the payment's counterparty and the kind (a mortgage of a type, or an investment plan). */
  products?: (
    | { counterparty: string; type: MortgageType }
    | { counterparty: string; investment: true; funds?: { fund: string; weight: number }[] }
    | { counterparty: string; insurance: Partial<InsuranceFacts> }
    | { counterparty: string; loan: Partial<LoanFacts> }
  )[];
  /** What the user wrote on a pattern: what it is for, and the last payment in months from today. */
  details?: { counterparty: string; purpose: string; endInMonths?: number }[];
  /** The home the mortgage is secured on, valued this many months ago. */
  collateral?: Omit<Home, 'valuedOn' | 'example'> & { valuedMonthsAgo: number };
  /** Repeating payment orders the bank knows, with their last date: the pattern of the same payment takes them along. */
  orders?: {
    counterparty: string;
    description: string;
    euros: number;
    dayOfMonth: number;
    lastInMonths?: number;
    toSavings?: boolean;
  }[];
}

/** A payment request in the example data: a card payment, who owes what, and who already paid it back. */
export interface SplitSample {
  daysAgo: number;
  euros: number;
  merchant: string;
  note: string;
  shares: {
    name: string;
    euros: number;
    expectedInDays: number;
    paidBack?: { daysAgo: number; counterparty: string; description: string };
  }[];
}

const FRIENDS = ['J JANSEN', 'M DE VRIES', 'S BAKKER', 'L MEIJER', 'D SMIT'];
const SUMMER = [6, 7];
const WINTER = [10, 11, 0, 1, 2];
const TERMS = [8, 9, 10, 11, 0, 1, 2, 3, 4, 5]; // tuition in ten terms, September to June
const QUARTERS = [0, 3, 6, 9];

function everyday(k: Kit, { d, dow, month }: DayCtx, h: Habits) {
  const weekend = dow === 5 || dow === 6,
    december = month === 11;
  const odds = (o: Odds | undefined, boost = 1) => (o && k.chance(o[0] * boost) ? k.between(o[1], o[2]) : 0);
  let v: number;
  if (h.shop && dow === 6)
    k.card(d, k.between(...h.shop), k.pick(['SUPERMARKT PLEIN', 'SUPERMARKT PLEIN', 'BUDGET FOODS', 'VERSE MARKT']));
  if (dow === 3 && (v = odds(h.midweek))) k.card(d, v, k.pick(['SUPERMARKT PLEIN', 'BUDGET FOODS']));
  if ((v = odds(h.small))) k.card(d, v, k.pick(['SM PLEIN', 'VERSE MARKT', 'BUDGET FOODS']));
  if (h.coffee && dow >= 1 && dow <= 5 && k.chance(h.coffee)) k.card(d, k.between(3.2, 7.8), 'KOFFIEHUIS NOORD');
  if (weekend && (v = odds(h.eatOut))) k.card(d, v, k.pick(['REST DE KADE', 'PIZZERIA NAPOLI']));
  if ((v = odds(h.takeaway))) k.ideal(d, v, 'BEZORGD ETEN');
  if (weekend && (v = odds(h.nights))) k.card(d, v, k.pick(['CAFE HET HOEKJE', 'CAFE HET HOEKJE', 'CLUB NACHTWACHT']));
  if (h.fuel && k.chance(h.fuel)) k.card(d, k.between(48, 78), 'TANKPUNT');
  if (h.parking && k.chance(h.parking)) k.card(d, k.between(2.5, 9), 'PARKEERSERVICE');
  if ((v = odds(h.ov))) k.card(d, v, 'OV REIZEN');
  if ((v = odds(h.clothes, december ? 2 : 1))) k.card(d, v, 'MODEHUIS LENTE');
  if ((v = odds(h.online, december ? 2.5 : 1))) k.ideal(d, v, 'WEBWINKEL KADO');
  if (h.electronics && k.chance(h.electronics)) k.card(d, k.between(45, 380), 'ELEKTROWERELD');
  if (h.games && k.chance(h.games)) k.ideal(d, k.pick([9.99, 19.99, 24.99, 39.99, 59.99]), 'GAMESTORE');
  if (h.drugstore && k.chance(h.drugstore)) k.card(d, k.between(6, 28), 'DROGIST DE LINDE');
  if (h.cash && k.chance(h.cash)) k.out(d, k.pick([20, 20, 50]), 'GELDAUTOMAAT CENTRUM', 'GELDAUTOMAAT');
  if (h.requests && k.chance(h.requests)) k.out(d, k.between(6, 35), `BETAALVERZOEK ${k.pick(FRIENDS)}`, '');
  if (h.requests && k.chance(h.requests / 3))
    k.inn(d, k.between(6, 40), `BETAALVERZOEK ONTVANGEN ${k.pick(FRIENDS)}`, '');
  if (h.home && k.chance(h.home)) k.card(d, k.between(18, 160), k.pick(['BOUWMARKT HAMER', 'WOONWINKEL NORD']));
  if ((v = odds(h.baby))) k.card(d, v, 'BABYWERELD');
}

const zorg = (k: Kit, m: MonthCtx, people = 1) =>
  k.debit(m.day(28), (m.ago < 12 ? 152.8 : 144.95) * people, 'ZORGZEKER', 'PREMIE');
/** The health insurer's deductible bills this calendar year: one around April and one around September (earlier in the year, fewer). */
const deductibleBills = (k: Kit, m: MonthCtx, april: number, september: number) => {
  const now = (m.month + m.ago) % 12,
    first = Math.min(8, now),
    second = Math.min(3, now);
  if (m.ago === first) k.debit(m.day(18), april, 'ZORGZEKER', 'EIGEN RISICO NOTA 1');
  if (m.ago === second && second !== first) k.debit(m.day(23), september, 'ZORGZEKER', 'EIGEN RISICO NOTA 2');
};
const allowance = (k: Kit, m: MonthCtx, what: string, euros: number) =>
  k.inn(m.day(20), euros, `BELASTINGDIENST TOESLAGEN ${what}`, 'BELASTINGDIENST');
const streammax = (k: Kit, m: MonthCtx) => k.debit(m.day(12), m.ago < 4 ? 13.99 : 11.99, 'STREAMMAX', 'ABO');

export const PROTOTYPES: Prototype[] = [
  {
    key: 'student_home',
    name: 'Studying, living with parents',
    age: 19,
    home: 'With parents',
    summary:
      'A basic student grant, a delivery job with changing hours, tuition in terms. Money goes to going out, clothes and games; a little is saved for a driving licence.',
    low: 1_500,
    savings: 165_000,
    buffer: 2_500,
    goals: [['Driving licence', null, 240_000, 62_000, 200, 300]],
    monthly(k, m) {
      k.inn(m.payday(24), 125.99, `DUO STUDIEFINANCIERING BASISBEURS ${m.ym}`, 'DUO');
      k.inn(
        m.payday(25),
        SUMMER.includes(m.month) ? k.between(640, 880) : k.between(330, 520),
        `LOON ${m.ym} FLITS BEZORGING`,
        'FLITS BEZORGING',
      );
      allowance(k, m, 'ZORGTOESLAG', m.ago < 12 ? 131 : 123);
      zorg(k, m);
      k.debit(m.day(18), 17.5, 'MOBITEL', 'SIM ONLY');
      k.debit(m.day(7), 5.99, 'MUSICBOX', 'STUDENT');
      if (TERMS.includes(m.month)) k.debit(m.day(26), m.ago < 4 ? 253 : 231.4, 'UNIVERSITEIT COLLEGEGELD', 'TERMIJN');
      if (m.month === 8 || m.month === 1) k.ideal(m.day(4, 2), k.between(85, 150), 'STUDIEBOEKEN CENTRAAL');
      if (m.month === 7) k.ideal(m.day(9), k.between(95, 140), 'FESTIVALTICKETS');
      k.save(m.day(27), SUMMER.includes(m.month) ? 150 : 30);
    },
    habits: () => ({
      small: [0.12, 3, 9],
      coffee: 0.2,
      eatOut: [0.08, 14, 28],
      takeaway: [0.06, 12, 22],
      nights: [0.36, 10, 32],
      ov: [0.03, 3, 12],
      clothes: [0.028, 18, 60],
      online: [0.035, 8, 38],
      games: 0.025,
      drugstore: 0.02,
      cash: 0.01,
      requests: 0.04,
    }),
  },
  {
    key: 'working_home',
    name: 'Working, living with parents',
    age: 21,
    home: 'With parents',
    summary:
      'A full-time job as a technician, board paid to the parents, a first car on a personal loan with what comes with it, and a little revolving credit. Spends freely on going out and saves a fixed amount for a place of their own.',
    low: 40_000,
    savings: 1_140_000,
    buffer: 10_000,
    goals: [
      ['A place of my own', 'shopping.home', 1_200_000, 960_000, 600, 180],
      ['Summer holiday', 'leisure.holidays', 120_000, 30_000, 60, 200],
    ],
    monthly(k, m) {
      k.inn(m.payday(25), m.ago < 10 ? 2040 : 1940, `SALARIS ${m.ym} TECHNIEK NOORD BV`, 'TECHNIEK NOORD BV');
      if (m.month === 4) k.inn(m.payday(25), 1750, 'VAKANTIEGELD TECHNIEK NOORD BV', 'TECHNIEK NOORD BV');
      k.out(m.day(1), 300, 'KOSTGELD', 'M DE BOER');
      k.debit(m.day(2), 94.6, 'AUTOPOLIS DIRECT', 'POLIS 88213');
      if (QUARTERS.includes(m.month)) k.debit(m.day(14), 87, 'MOTORRIJTUIGENBELASTING', 'KENTEKEN ZZ-456-X');
      if (m.month === 3) k.card(m.day(11), k.between(280, 520), 'GARAGE VAN DIJK');
      k.debit(m.day(18), 34, 'MOBITEL', 'ABONNEMENT MET TOESTEL');
      zorg(k, m);
      k.debit(m.day(5), 29.95, 'FITPOINT', 'LIDMAATSCHAP');
      streammax(k, m);
      k.debit(m.day(7), 10.99, 'MUSICBOX', 'PREMIUM');
      if (m.month === 6) k.card(m.day(8), k.between(650, 900), 'REISBUREAU ZON');
      // The first car, bought with a personal loan 20 months ago; since this spring also revolving credit, used for a new laptop and phone.
      if (m.ago <= 19) k.debit(m.day(20), 194.9, 'KREDIETBANK', 'AFLOSSING PERSOONLIJKE LENING 4471');
      if (m.ago <= 7) k.debit(m.day(3), 50, 'FLEXKREDIET NOORD', 'DOORLOPEND KREDIET 90215');
      k.save(m.day(26), m.ago <= 19 ? 150 : 400);
    },
    habits: () => ({
      small: [0.15, 4, 12],
      coffee: 0.15,
      eatOut: [0.2, 18, 45],
      takeaway: [0.1, 14, 28],
      nights: [0.5, 20, 60],
      fuel: 0.1,
      parking: 0.05,
      clothes: [0.05, 30, 120],
      online: [0.07, 15, 90],
      electronics: 0.012,
      games: 0.03,
      drugstore: 0.03,
      cash: 0.02,
      requests: 0.03,
    }),
    details: [{ counterparty: 'KREDIETBANK', purpose: 'Car' }],
    products: [
      { counterparty: 'KREDIETBANK', loan: { kind: 'personal', balance: 496800, ratePct: 7.9 } },
      { counterparty: 'FLEXKREDIET NOORD', loan: { kind: 'revolving', balance: 138000, ratePct: 9.9, limit: 250000 } },
    ],
  },
  {
    key: 'student_room',
    name: 'Studying, renting a room',
    age: 22,
    home: 'A room in a student house',
    summary:
      'A grant with a loan on top and a job in a café pay for a room, tuition and groceries. The month is tight: little is left at the end and savings are sometimes needed.',
    low: 800,
    savings: 43_000,
    buffer: 2_500,
    goals: [['Laptop for my thesis', 'shopping.electronics', 90_000, 21_000, 90, 180]],
    monthly(k, m) {
      k.inn(m.payday(24), m.ago < 12 ? 771.3 : 742.1, `DUO STUDIEFINANCIERING BEURS EN LENING ${m.ym}`, 'DUO');
      k.inn(
        m.payday(5),
        SUMMER.includes(m.month) ? k.between(760, 980) : k.between(470, 700),
        `LOON GRAND CAFE DE BRUG`,
        'GRAND CAFE DE BRUG',
      );
      allowance(k, m, 'ZORGTOESLAG', m.ago < 12 ? 131 : 123);
      k.debit(m.day(1), m.ago < 12 ? 565 : 545, 'STUDENTSTAD KAMERS', 'HUUR KAMER 14B');
      zorg(k, m);
      k.debit(m.day(18), 20, 'MOBITEL', 'SIM ONLY');
      k.out(m.day(3), 12.5, 'BETAALVERZOEK INTERNET HUIS', 'T VISSER');
      if (TERMS.includes(m.month)) k.debit(m.day(26), m.ago < 4 ? 253 : 231.4, 'UNIVERSITEIT COLLEGEGELD', 'TERMIJN');
      if (m.month === 8 || m.month === 1) k.ideal(m.day(4, 2), k.between(95, 170), 'STUDIEBOEKEN CENTRAAL');
      if (m.ago <= 14) k.debit(m.day(5), 24.95, 'FITPOINT', 'STUDENT');
      k.debit(m.day(7), 5.99, 'MUSICBOX', 'STUDENT');
      k.debit(m.day(10), 16.9, 'FIETSPLAN RONDJE', 'ABONNEMENT');
      if (m.month === 7) k.ideal(m.day(9), k.between(110, 160), 'FESTIVALTICKETS');
      if (SUMMER.includes(m.month)) k.save(m.day(8), 120);
      if (m.month === 0 || m.month === 9) k.save(m.day(19), -100);
    },
    habits: () => ({
      shop: [26, 50],
      midweek: [0.6, 9, 22],
      small: [0.14, 3, 10],
      coffee: 0.1,
      eatOut: [0.06, 14, 30],
      takeaway: [0.09, 12, 24],
      nights: [0.5, 10, 32],
      ov: [0.05, 4, 16],
      clothes: [0.025, 18, 60],
      online: [0.035, 8, 40],
      games: 0.008,
      drugstore: 0.03,
      cash: 0.01,
      requests: 0.05,
    }),
    splits: [
      {
        daysAgo: 2,
        euros: 41.85,
        merchant: 'SUPERMARKT PLEIN',
        note: 'House dinner',
        shares: [
          { name: 'Noa', euros: 13.95, expectedInDays: 5 },
          {
            name: 'Ruben',
            euros: 13.95,
            expectedInDays: 5,
            paidBack: { daysAgo: 1, counterparty: 'R. VAN DAM', description: 'Huisdiner' },
          },
        ],
      },
    ],
  },
  {
    key: 'starter_shared',
    name: 'First job, sharing a flat',
    age: 25,
    home: 'A shared rented flat',
    summary:
      'A first salary with a raise after the first year, half of a flat with a friend and a student loan being paid off. Eats out often, travels twice a year and saves every month.',
    low: 14_000,
    savings: 615_000,
    buffer: 15_000,
    goals: [
      ['Emergency fund', null, 500_000, 310_000, 300, 240],
      ['Trip to Japan', 'leisure.holidays', 320_000, 85_000, 120, 300],
    ],
    monthly(k, m) {
      k.inn(m.payday(25), m.ago < 9 ? 2520 : 2380, `SALARIS ${m.ym} MEDIAHUIS AMSTEL`, 'MEDIAHUIS AMSTEL');
      if (m.month === 4) k.inn(m.payday(25), 2050, 'VAKANTIEGELD MEDIAHUIS AMSTEL', 'MEDIAHUIS AMSTEL');
      k.debit(m.day(1), m.ago < 12 ? 815 : 790, 'VESTA WONEN', 'HUUR 2E VERDIEPING');
      k.debit(
        m.day(27, 1),
        WINTER.includes(m.month) ? k.between(92, 120) : k.between(52, 74),
        'NOORDENERGIE',
        'TERMIJN',
      );
      k.debit(m.day(3), 23.75, 'GLASNET', 'INTERNET');
      zorg(k, m);
      k.debit(m.day(18), 27, 'MOBITEL', 'ABONNEMENT');
      k.debit(m.day(26), 96.4, 'DUO TERUGBETALING', 'STUDIESCHULD');
      if (m.ago <= 10) k.out(m.day(15), 150, 'TERUGBETALING LENING OUDERS', 'P DE BOER');
      k.debit(m.day(9), 13.85, 'VERZEKERAAR UNIE', 'AANSPRAKELIJKHEID EN INBOEDEL');
      k.debit(m.day(5), 29.95, 'FITPOINT', 'LIDMAATSCHAP');
      streammax(k, m);
      k.debit(m.day(7), 10.99, 'MUSICBOX', 'PREMIUM');
      k.debit(m.day(20), 2.99, 'CLOUDDRIVE', '200GB');
      if (m.month === 6) k.card(m.day(8), k.between(800, 1100), 'REISBUREAU ZON');
      if (m.month === 9) k.card(m.day(15), k.between(300, 450), 'REISBUREAU ZON');
      if (m.ago === 16) k.card(m.day(13), k.between(420, 640), 'WOONWINKEL NORD');
      k.save(m.day(26), 200);
      // Started investing a little half a year ago; the app has not been told yet, so it asks.
      if (m.ago <= 7) k.out(m.day(10), 50, 'INLEG BELEGGINGSREKENING', 'FLUX BELEGGEN');
    },
    habits: () => ({
      shop: [38, 70],
      midweek: [0.7, 14, 32],
      small: [0.14, 4, 14],
      coffee: 0.22,
      eatOut: [0.22, 25, 55],
      takeaway: [0.08, 16, 30],
      nights: [0.22, 15, 42],
      ov: [0.3, 4, 13],
      clothes: [0.035, 25, 110],
      online: [0.045, 12, 70],
      electronics: 0.01,
      drugstore: 0.04,
      cash: 0.012,
      requests: 0.05,
      home: 0.01,
    }),
    orders: [
      {
        counterparty: 'P DE BOER',
        description: 'TERUGBETALING LENING OUDERS',
        euros: 150,
        dayOfMonth: 15,
        lastInMonths: 0,
      },
      // The monthly €200 to savings is a standing order at the bank, to the own savings account.
      { counterparty: 'EIGEN REKENING', description: 'SPAREN', euros: 200, dayOfMonth: 26, toSavings: true },
    ],
    details: [{ counterparty: 'P DE BOER', purpose: 'Paying back my parents' }],
    // Study debt at DUO: the app knows it as a loan; the money from the parents it still asks about.
    products: [{ counterparty: 'DUO TERUGBETALING', loan: { kind: 'study' } }],
    splits: [
      {
        daysAgo: 9,
        euros: 96.6,
        merchant: 'REST DE KADE',
        note: 'Birthday dinner',
        shares: [
          {
            name: 'Lotte',
            euros: 32.2,
            expectedInDays: 7,
            paidBack: { daysAgo: 6, counterparty: 'L. SMIT', description: 'Etentje De Kade' },
          },
          { name: 'Jesse', euros: 32.2, expectedInDays: 7 },
        ],
      },
    ],
  },
  {
    key: 'couple_renting',
    name: 'Living together, renting',
    age: 28,
    home: 'A rented house, with a partner',
    summary:
      'One salary on this account and a monthly contribution from the partner for the fixed costs. A car, a complete household, and a large amount set aside every month for a house.',
    low: 31_000,
    savings: 1_680_000,
    buffer: 25_000,
    goals: [
      ['Deposit for a house', 'living.housing', 3_000_000, 1_420_000, 500, 700],
      ['Wedding', 'leisure', 800_000, 150_000, 90, 500],
    ],
    monthly(k, m) {
      k.inn(m.payday(24), m.ago < 12 ? 3080 : 2950, `SALARIS ${m.ym} EMPLOYER BV`, 'EMPLOYER BV');
      if (m.month === 4) k.inn(m.payday(24), 2400, 'VAKANTIEGELD EMPLOYER BV', 'EMPLOYER BV');
      k.inn(nextBankingDay(m.day(1)), 975, 'BIJDRAGE VASTE LASTEN', 'S BAKKER');
      k.debit(m.day(1), m.ago < 12 ? 1385 : 1335, 'WOONSTAD HUUR', 'KLANT 51907');
      k.debit(
        m.day(27, 1),
        WINTER.includes(m.month) ? k.between(170, 215) : k.between(100, 135),
        'NOORDENERGIE',
        'TERMIJN',
      );
      k.debit(m.day(15), 21.4, 'WATERNET REGIO', 'TERMIJNBEDRAG');
      k.debit(m.day(3), 52.5, 'GLASNET', 'INTERNET EN TV');
      k.debit(m.day(18, 1), k.between(27, 32), 'MOBITEL', 'ABONNEMENT');
      zorg(k, m);
      deductibleBills(k, m, 128.4, 96.1);
      k.debit(m.day(2), 61.3, 'AUTOPOLIS DIRECT', 'POLIS 60417');
      if (QUARTERS.includes(m.month)) k.debit(m.day(14), 109, 'MOTORRIJTUIGENBELASTING', 'KENTEKEN KK-789-L');
      k.debit(m.day(9), 21.9, 'VERZEKERAAR UNIE', 'WOONPAKKET');
      if (m.month === 1) k.debit(m.day(26), m.ago < 12 ? 365 : 349, 'GEMEENTE BELASTINGEN', 'AANSLAG');
      streammax(k, m);
      k.debit(m.day(7), 17.99, 'MUSICBOX', 'DUO');
      if (m.month === 6) {
        k.save(m.day(5), -900);
        k.card(m.day(8), k.between(1400, 1900), 'REISBUREAU ZON');
      }
      if (m.month === 8) k.card(m.day(17), k.between(300, 480), 'GARAGE VAN DIJK');
      if (m.ago >= 20 && m.ago <= 22) {
        k.save(m.day(8), -600);
        k.card(m.day(13, 3), k.between(400, 800), 'WOONWINKEL NORD');
      }
      // An index fund plan by standing order for almost two years: €250 of the €650 a month they set aside goes there,
      // and in January €1000 of the savings went in as an extra deposit.
      k.save(m.day(26), m.ago <= 22 ? 400 : 650);
      if (m.ago <= 22) k.out(m.day(2), 250, 'PERIODIEKE INLEG 4471', 'INDEXFONDS DIRECT');
      if (m.ago === 11) {
        k.save(m.day(19), -1000);
        k.out(m.day(20), 1000, 'EXTRA INLEG 4471', 'INDEXFONDS DIRECT');
      }
    },
    orders: [{ counterparty: 'INDEXFONDS DIRECT', description: 'PERIODIEKE INLEG 4471', euros: 250, dayOfMonth: 2 }],
    // The health insurer's letter for next year and the car insurance's renewal; the home insurance is left for the app to ask about.
    products: [
      {
        counterparty: 'INDEXFONDS DIRECT',
        investment: true,
        funds: [
          { fund: 'world', weight: 70 },
          { fund: 'emerging', weight: 10 },
          { fund: 'globalbond', weight: 20 },
        ],
      },
      { counterparty: 'ZORGZEKER', insurance: { newPremium: 15995 } },
      { counterparty: 'AUTOPOLIS DIRECT', insurance: { renewsOn: '2027-03-01' as Day } },
    ],
    habits: () => ({
      shop: [72, 125],
      midweek: [0.75, 22, 48],
      small: [0.16, 6, 22],
      coffee: 0.18,
      eatOut: [0.32, 40, 95],
      takeaway: [0.1, 22, 40],
      nights: [0.1, 15, 40],
      fuel: 0.075,
      parking: 0.05,
      ov: [0.04, 4, 18],
      clothes: [0.04, 30, 140],
      online: [0.06, 12, 85],
      electronics: 0.01,
      drugstore: 0.04,
      cash: 0.015,
      requests: 0.01,
      home: 0.02,
    }),
  },
  {
    key: 'family_baby',
    name: 'Married, a baby, own house',
    age: 30,
    home: 'An owner-occupied house, with partner and child',
    summary:
      'Two salaries, a mortgage, and a baby born a year ago: the partner works fewer hours since, childcare and its allowance started, eating out became rare and less can be saved.',
    low: 42_000,
    savings: 1_950_000,
    buffer: 40_000,
    goals: [
      ['House maintenance fund', 'shopping.home', 600_000, 240_000, 300, 400],
      ['Family car', 'transport.car', 900_000, 180_000, 150, 600],
    ],
    details: [{ counterparty: 'WARMTEFONDS', purpose: 'Solar panels', endInMonths: 106 }],
    collateral: {
      name: 'Our home',
      marketValue: 545_000_00,
      valuedMonthsAgo: 20,
      valuation: 'appraisal',
      wozValue: 512_000_00,
      wozYear: 2026,
      nhg: false,
      energyLabel: 'B',
      builtYear: 1998,
    },
    products: [
      { counterparty: 'HYPOTHEEKBANK NEDERLAND', type: 'annuity' },
      { counterparty: 'WONINGFONDS HYPOTHEKEN', type: 'interest_only' },
      { counterparty: 'SPAARHYPOTHEEK DIRECT', type: 'savings' },
      // Two adults on one health policy, so twice the deductible; the home package covers four things.
      { counterparty: 'WARMTEFONDS', loan: { kind: 'energy' } },
      { counterparty: 'ZORGZEKER', insurance: { deductible: 77000 } },
      {
        counterparty: 'VERZEKERAAR UNIE',
        insurance: { covers: ['liability', 'contents', 'home', 'life'], renewsOn: '2027-01-01' as Day },
      },
    ],
    monthly(k, m) {
      const born = m.ago <= 13,
        care = m.ago <= 9;
      k.inn(m.payday(24), m.ago < 12 ? 2980 : 2860, `SALARIS ${m.ym} EMPLOYER BV`, 'EMPLOYER BV');
      k.inn(m.payday(25), m.ago > 9 ? 1980 : 1490, `SALARIS ${m.ym} ZORGGROEP WEST`, 'ZORGGROEP WEST');
      if (m.month === 4) {
        k.inn(m.payday(24), 2350, 'VAKANTIEGELD EMPLOYER BV', 'EMPLOYER BV');
        k.inn(m.payday(25), 1350, 'VAKANTIEGELD ZORGGROEP WEST', 'ZORGGROEP WEST');
      }
      // Three loan parts: an annuity, an older interest-only part that is due at once in twenty years,
      // and an interest-only part with a blocked savings account (ROH + ROS).
      k.debit(m.day(1), 845, 'HYPOTHEEKBANK NEDERLAND', 'HYPOTHEEK 4471200');
      k.debit(m.day(1), 200, 'WONINGFONDS HYPOTHEKEN', 'AFLOSSINGSVRIJ 20931');
      k.debit(m.day(1), 612.4, 'SPAARHYPOTHEEK DIRECT', 'BANKSPAARHYPOTHEEK 88301');
      if (m.ago <= 14) k.debit(m.day(28), 89.5, 'WARMTEFONDS', 'ENERGIEBESPAARLENING 55120');
      k.debit(
        m.day(27, 1),
        WINTER.includes(m.month) ? k.between(185, 240) : k.between(110, 150),
        'NOORDENERGIE',
        'TERMIJN',
      );
      k.debit(m.day(15), 26.8, 'WATERNET REGIO', 'TERMIJNBEDRAG');
      k.debit(m.day(3), 55, 'GLASNET', 'INTERNET EN TV');
      k.debit(m.day(18, 1), k.between(46, 52), 'MOBITEL', 'TWEE ABONNEMENTEN');
      zorg(k, m, 2);
      deductibleBills(k, m, 210, 175);
      k.debit(m.day(2), 68.3, 'AUTOPOLIS DIRECT', 'POLIS 77120');
      if (QUARTERS.includes(m.month)) k.debit(m.day(14), 118, 'MOTORRIJTUIGENBELASTING', 'KENTEKEN XX-123-Y');
      k.debit(m.day(9), 58.4, 'VERZEKERAAR UNIE', 'WOONPAKKET EN OVERLIJDENSRISICO');
      if (m.month === 1) k.debit(m.day(26), m.ago < 12 ? 792 : 758, 'GEMEENTE BELASTINGEN', 'AANSLAG');
      streammax(k, m);
      if (care) {
        k.debit(m.day(27), 1045, 'KINDEROPVANG DE REGENBOOG', 'FACTUUR');
        allowance(k, m, 'KINDEROPVANGTOESLAG', 648);
      }
      if (m.ago <= 12 && QUARTERS.includes(m.month)) k.inn(m.day(2), 279.5, 'KINDERBIJSLAG KWARTAAL', 'KINDERBIJSLAG');
      if (m.ago >= 13 && m.ago <= 16) {
        k.save(m.day(6), -400);
        k.card(m.day(14, 5), k.between(250, 700), 'BABYWERELD');
      }
      if (m.month === 6) k.card(m.day(8), born ? k.between(700, 1000) : k.between(1500, 2000), 'REISBUREAU ZON');
      if (m.month === 8) k.card(m.day(17), k.between(320, 520), 'GARAGE VAN DIJK');
      k.save(m.day(26), born ? 550 : 1100);
    },
    habits: (d) =>
      d.ago <= 13
        ? {
            shop: [95, 150],
            midweek: [0.8, 26, 55],
            small: [0.18, 6, 22],
            coffee: 0.1,
            eatOut: [0.08, 40, 80],
            takeaway: [0.09, 24, 42],
            fuel: 0.09,
            parking: 0.04,
            clothes: [0.04, 25, 110],
            online: [0.07, 12, 80],
            electronics: 0.008,
            drugstore: 0.08,
            cash: 0.01,
            requests: 0.008,
            home: 0.035,
            baby: [0.12, 8, 45],
          }
        : {
            shop: [80, 130],
            midweek: [0.75, 22, 48],
            small: [0.15, 6, 22],
            coffee: 0.2,
            eatOut: [0.3, 45, 100],
            takeaway: [0.1, 24, 42],
            nights: [0.08, 15, 40],
            fuel: 0.085,
            parking: 0.05,
            clothes: [0.045, 30, 140],
            online: [0.06, 12, 85],
            electronics: 0.01,
            drugstore: 0.04,
            cash: 0.012,
            requests: 0.01,
            home: 0.04,
          },
  },
  {
    key: 'single_saver',
    name: 'Single, renting, saving well',
    age: 34,
    home: 'A rented apartment, alone',
    summary:
      'A good salary as a project manager, an apartment of their own, no debts and a fixed amount saved every month. The savings are well past a buffer and the goals: room to start investing, which the app points out.',
    low: 75_000,
    savings: 3_820_000,
    buffer: 30_000,
    goals: [
      ['New bike', null, 250_000, 160_000, 120, 150],
      ['Sabbatical', 'leisure.holidays', 900_000, 260_000, 200, 900],
    ],
    monthly(k, m) {
      k.inn(m.payday(23), m.ago < 10 ? 4120 : 3940, `SALARIS ${m.ym} BOUWADVIES OOST`, 'BOUWADVIES OOST');
      if (m.month === 4) k.inn(m.payday(23), 3100, 'VAKANTIEGELD BOUWADVIES OOST', 'BOUWADVIES OOST');
      k.debit(m.day(1), m.ago < 12 ? 1265 : 1220, 'STADSWONEN VERHUUR', 'HUUR APPARTEMENT 3B');
      k.debit(
        m.day(27, 1),
        WINTER.includes(m.month) ? k.between(95, 125) : k.between(58, 80),
        'NOORDENERGIE',
        'TERMIJN',
      );
      k.debit(m.day(15), 14.2, 'WATERNET REGIO', 'TERMIJNBEDRAG');
      k.debit(m.day(3), 44.5, 'GLASNET', 'INTERNET');
      k.debit(m.day(18), 22, 'MOBITEL', 'SIM ONLY');
      zorg(k, m);
      deductibleBills(k, m, 96.5, 74.2);
      k.debit(m.day(9), 16.9, 'VERZEKERAAR UNIE', 'AANSPRAKELIJKHEID EN INBOEDEL');
      if (m.month === 1) k.debit(m.day(26), m.ago < 12 ? 312 : 298, 'GEMEENTE BELASTINGEN', 'AANSLAG');
      k.debit(m.day(5), 34.95, 'FITPOINT', 'LIDMAATSCHAP');
      streammax(k, m);
      k.debit(m.day(7), 10.99, 'MUSICBOX', 'PREMIUM');
      if (m.month === 5) k.card(m.day(10), k.between(900, 1300), 'REISBUREAU ZON');
      if (m.month === 9) k.card(m.day(4), k.between(500, 750), 'REISBUREAU ZON');
      k.save(m.day(24), 1300);
    },
    orders: [{ counterparty: 'EIGEN REKENING', description: 'SPAREN', euros: 1300, dayOfMonth: 24, toSavings: true }],
    habits: () => ({
      shop: [45, 80],
      midweek: [0.6, 15, 35],
      small: [0.14, 4, 16],
      coffee: 0.25,
      eatOut: [0.3, 30, 70],
      takeaway: [0.08, 18, 32],
      nights: [0.15, 15, 45],
      ov: [0.25, 4, 16],
      clothes: [0.04, 30, 130],
      online: [0.05, 12, 80],
      electronics: 0.01,
      drugstore: 0.04,
      cash: 0.01,
      requests: 0.03,
      home: 0.01,
    }),
  },
];

export const prototype = (key: unknown) => PROTOTYPES.find((p) => p.key === key);
export const prototypeList = () =>
  PROTOTYPES.map(({ key, name, age, home, summary }) => ({ key, name, age, home, summary }));

/** A valid Dutch IBAN at a made-up bank (code LEND), for the example data: the check digits are real, the account is not. */
export const lenderIban = (n: number) => madeUpIban('LEND', n);
/** A made-up Dutch account number with the right check digits, for a made-up bank code. */
export function madeUpIban(bank: string, n: number): string {
  const bban = `${bank}${String(n).padStart(10, '0')}`;
  const digits = `${bban}NL00`.replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
  const check = 98 - Number(BigInt(digits) % 97n);
  return `NL${String(check).padStart(2, '0')}${bban}`;
}
/** Lenders in the example data collect by direct debit; like a real one, the booking shows their account. */
const LENDER_ACCOUNTS: Record<string, string> = Object.fromEntries(
  [
    'KREDIETBANK',
    'FLEXKREDIET NOORD',
    'DUO TERUGBETALING',
    'WARMTEFONDS',
    'HYPOTHEEKBANK NEDERLAND',
    'WONINGFONDS HYPOTHEKEN',
    'SPAARHYPOTHEEK DIRECT',
  ].map((name, i) => [name, lenderIban(4471000 + i * 1013)]),
);

/** Two years of transactions ending today. The same prototype on the same day gives the same data. */
export function generate(
  p: Prototype,
  day: Day,
  current: string,
  savings: string,
  idPrefix: string,
): IncomingTransaction[] {
  const r = rng(PROTOTYPES.indexOf(p) * 7919 + 20261210);
  const start = addMonths(monthStart(day), -MONTHS);
  const out: IncomingTransaction[] = [];
  let n = 0;
  const add = (
    date: Day,
    euros: number,
    description: string,
    counterparty: string | null,
    accountRef = current,
    counterpartyAccount: string | null = null,
  ) => {
    if (date < start || date > day) return;
    out.push({
      externalId: `${idPrefix}-${++n}`,
      accountRef,
      bookingDate: date,
      amount: Math.round(euros * 100),
      description,
      counterpartyName: counterparty || null,
      counterpartyAccount,
    });
  };
  const between = (a: number, b: number) => a + r() * (b - a);
  const k: Kit = {
    between,
    pick: (xs) => xs[Math.floor(r() * xs.length)],
    chance: (q) => r() < q,
    inn: (date, euros, description, counterparty) => add(date, euros, description, counterparty),
    out: (date, euros, description, counterparty) => add(date, -euros, description, counterparty),
    card: (date, euros, name) =>
      add(
        date,
        -euros,
        `BEA NR:${Math.floor(between(10000, 99999))} ${date.slice(8)}.${date.slice(5, 7)} ${name} PAS012`,
        name,
      ),
    debit: (date, euros, name, ref) =>
      add(nextBankingDay(date), -euros, `SEPA INCASSO ${name} ${ref}`, name, current, LENDER_ACCOUNTS[name] ?? null),
    ideal: (date, euros, name) => add(date, -euros, `IDEAL ${name} ${Math.floor(between(100000, 999999))}`, name),
    save: (date, euros) => {
      const [from, to] = euros > 0 ? [current, savings] : [savings, current];
      add(
        date,
        -Math.abs(euros),
        euros > 0 ? 'OVERBOEKING NAAR SPAARREKENING' : 'OVERBOEKING NAAR BETAALREKENING',
        'EIGEN REKENING',
        from,
        to,
      );
      add(
        date,
        Math.abs(euros),
        euros > 0 ? 'OVERBOEKING VAN BETAALREKENING' : 'OVERBOEKING VAN SPAARREKENING',
        'EIGEN REKENING',
        to,
        from,
      );
    },
  };
  for (let m = start, i = 0; m <= day; m = addMonths(m, 1), i++)
    p.monthly(k, {
      m,
      ago: MONTHS - i,
      month: toDate(m).getUTCMonth(),
      ym: m.slice(0, 7),
      day: (d, jitter = 0) => addDays(m, d - 1 + Math.round(between(-jitter, jitter))),
      payday: (d) => previousBankingDay(addDays(m, d - 1)),
    });
  const first = toDate(monthStart(day));
  for (let d = start; d <= day; d = addDays(d, 1)) {
    const t = toDate(d);
    const ctx = {
      d,
      dow: t.getUTCDay(),
      month: t.getUTCMonth(),
      ago: (first.getUTCFullYear() - t.getUTCFullYear()) * 12 + first.getUTCMonth() - t.getUTCMonth(),
    };
    everyday(k, ctx, p.habits(ctx));
  }
  for (const s of p.splits ?? []) {
    k.card(addDays(day, -s.daysAgo), s.euros, s.merchant);
    for (const x of s.shares)
      if (x.paidBack)
        k.inn(addDays(day, -x.paidBack.daysAgo), x.euros, x.paidBack.description, x.paidBack.counterparty);
  }
  return out.sort((a, b) => a.bookingDate.localeCompare(b.bookingDate));
}

/** The balance two years ago that makes the lowest point of the current account come out at `low`. */
export function openingBalance(p: Prototype, items: IncomingTransaction[], current: string) {
  let run = 0,
    min = 0;
  for (const i of items) if (i.accountRef === current) min = Math.min(min, (run += i.amount));
  return p.low - min;
}

/**
 * Removes the transactions of a user and everything worked out from them. With `everything` also
 * the accounts, goals and budgets, so that a prototype can start clean. Rules, calculations,
 * preferences and the sign-in stay.
 */
export async function clearData(c: Client, userId: string, everything: boolean) {
  for (const t of [
    'home_collateral',
    'incoming_request',
    'request_link',
    'payment_share',
    'transfer_request',
    'measure_action',
    'payday',
    'nudge',
    'nudge_rule_user_state',
    'life_event',
    'forecast_item',
    'payment_commitment',
    'recurring_series',
    'transaction_split',
    'transaction_raw',
    'transaction',
    'transaction_key',
    'spend_daily',
    'spend_monthly',
    'calculation_result',
    'calculation_history',
    'batch_load',
  ])
    await c.query(`DELETE FROM ${t} WHERE user_id = $1`, [userId]);
  await c.query(`UPDATE budget_settings SET income_pattern = NULL, fin_month_review = NULL WHERE user_id = $1`, [
    userId,
  ]);
  if (everything)
    for (const t of ['goal', 'category_budget', 'account'])
      await c.query(`DELETE FROM ${t} WHERE user_id = $1`, [userId]);
  else await c.query(`UPDATE account SET last_transaction_at = NULL, updated_at = now() WHERE user_id = $1`, [userId]);
  await c.query(`UPDATE app_user SET data_version = data_version + 1, updated_at = now() WHERE id = $1`, [userId]);
}

async function freeRef(c: Client) {
  for (;;) {
    // Made up, but with the right check digits: it can be shown to pay back to, like a real account number.
    const ref = madeUpIban('SYNT', randomInt(0, 1e10));
    if (!(await c.query(`SELECT 1 FROM account WHERE external_ref = $1`, [ref])).rowCount) return ref;
  }
}

/**
 * Gives a user without accounts the accounts, transactions, buffer and goals of a prototype. With
 * `since` only the bank data from that day on, as for someone who connected their bank later; with
 * `'none'` no accounts and no bank data yet, only the buffer and the goals.
 */
export async function loadPrototype(c: Client, userId: string, p: Prototype, day: Day, since?: Day | 'none') {
  const bank = since !== 'none';
  const current = bank ? await freeRef(c) : '',
    savings = bank ? await freeRef(c) : '';
  const items = bank
    ? generate(p, day, current, savings, `syn-${userId}`).filter((i) => !since || i.bookingDate >= since)
    : [];
  const flow = (ref: string) => items.filter((i) => i.accountRef === ref).reduce((s, i) => s + i.amount, 0);
  const opening = openingBalance(p, items, current);
  if (bank)
    await c.query(
      `INSERT INTO account (user_id, external_ref, type, currency, name, is_main_income, in_free_to_spend, balance, balance_at, source, logo_url, created_at) VALUES
       ($1, $2, 'current', 'EUR', 'Current account', true, true, $4, now(), 'internal', '/logos/bank-home.svg', now()),
       ($1, $3, 'savings', 'EUR', 'Savings account', false, false, $5, now(), 'internal', '/logos/bank-home.svg', now() + interval '1 second')`,
      [userId, current, savings, opening, p.savings - flow(savings)],
    );
  await c.query(
    `INSERT INTO budget_settings (user_id, safety_buffer) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET safety_buffer = EXCLUDED.safety_buffer`,
    [userId, p.buffer],
  );
  const res = bank ? await ingest(c, userId, items, { source: 'synthetic', historical: true }) : { inserted: 0 };
  const cat = async (path: string | null) =>
    path
      ? ((await c.query(`SELECT id FROM category WHERE owner_user_id IS NULL AND path = $1::ltree`, [path])).rows[0]
          ?.id ?? null)
      : null;
  for (const [name, category, target, balance, started, due] of p.goals) {
    const start = addDays(day, -started),
      end = addDays(day, due);
    await c.query(
      `INSERT INTO goal (user_id, name, category_id, target_amount, currency, target_date, start_date, balance, last_milestone) VALUES ($1,$2,$3,$4,'EUR',$5,$6,$7,$8)`,
      [
        userId,
        name,
        await cat(category),
        target,
        end,
        start,
        balance,
        goalStatus({ target, balance, startDate: start, targetDate: end }, day).milestone,
      ],
    );
  }
  await ensureGoalExamples(c, userId);
  if (!bank) return { accounts: 0, transactions: 0, goals: p.goals.length };
  for (const s of p.splits ?? []) {
    const id = (
      await c.query(
        `SELECT t.id FROM transaction t JOIN account a ON a.id = t.account_id WHERE t.user_id = $1 AND a.external_ref = $2 AND t.booking_date = $3 AND t.amount = $4 AND t.counterparty_name ILIKE $5 LIMIT 1`,
        [userId, current, addDays(day, -s.daysAgo), -Math.round(s.euros * 100), s.merchant],
      )
    ).rows[0]?.id;
    if (!id) continue;
    for (const x of s.shares)
      await c.query(
        `INSERT INTO payment_share (user_id, transaction_id, name, amount, note, expected_on, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          userId,
          id,
          x.name,
          Math.round(x.euros * 100),
          s.note,
          addDays(day, -s.daysAgo + x.expectedInDays),
          addDays(day, -s.daysAgo),
        ],
      );
    await setShared(c, userId, id);
  }
  // Standing orders at the bank for the next payment, with their last date if they have one.
  const orders: CommitmentInput[] = (p.orders ?? []).map((o, i) => {
    const thisMonth = addDays(monthStart(day), o.dayOfMonth - 1);
    const due = thisMonth > day ? thisMonth : addMonths(thisMonth, 1);
    return {
      kind: 'payment_order',
      externalId: `syn-order-${userId}-${i}`,
      accountRef: current,
      counterpartyName: o.counterparty,
      description: o.description,
      counterpartyAccount: o.toSavings ? savings : null,
      amount: Math.round(o.euros * 100),
      dueDate: due,
      cadence: 'monthly',
      endDate: o.lastInMonths === undefined ? null : addMonths(due, o.lastInMonths),
    };
  });
  if (orders.length) await upsertCommitments(c, userId, orders);
  return { accounts: 2, transactions: res.inserted, goals: p.goals.length };
}

/** What the example user wrote on their patterns. Returns how many. */
export async function sampleDetails(c: Client, userId: string, p: Prototype, day: Day) {
  let n = 0;
  for (const d of p.details ?? []) {
    const r = await c.query(
      `UPDATE recurring_series SET purpose = $3, end_date = coalesce($4::date, end_date), end_source = CASE WHEN $4::date IS NULL THEN end_source ELSE 'user' END
       WHERE user_id = $1 AND id IN (SELECT recurring_series_id FROM transaction WHERE user_id = $1 AND counterparty_name ILIKE $2 AND recurring_series_id IS NOT NULL)`,
      [userId, d.counterparty, d.purpose, d.endInMonths == null ? null : addMonths(monthStart(day), d.endInMonths)],
    );
    n += r.rowCount ?? 0;
  }
  return n;
}

/** Fills in the products of a prototype with example figures, once its recurring patterns are found. Returns how many. */
export async function sampleProducts(c: Client, userId: string, p: Prototype, day: Day) {
  let n = 0;
  for (const x of p.products ?? []) {
    const s = (
      await c.query(
        `SELECT s.id, s.amount_expected::float8 AS amount FROM recurring_series s WHERE s.user_id = $1 AND s.status = 'active' AND s.cadence = 'monthly' AND s.direction = 'out'
         AND s.id IN (SELECT recurring_series_id FROM transaction WHERE user_id = $1 AND counterparty_name ILIKE $2) LIMIT 1`,
        [userId, x.counterparty],
      )
    ).rows[0];
    if (!s) continue;
    let facts: object;
    if ('loan' in x) {
      const row = (
        await c.query(
          `SELECT coalesce(nullif(m.display_name, 'Unknown'), s.label) AS name, s.purpose, s.cadence, s.next_expected AS "nextExpected", s.end_date AS "endDate"
         FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id WHERE s.id = $1`,
          [s.id],
        )
      ).rows[0];
      facts = { ...exampleLoan({ ...row, amount: s.amount }, day, x.loan.kind), ...x.loan, balanceOn: day };
    } else if ('insurance' in x) {
      const row = (
        await c.query(`SELECT category_id AS "categoryId", label AS name FROM recurring_series WHERE id = $1`, [s.id])
      ).rows[0];
      const ex = exampleInsurance({ ...row, amount: s.amount }, day);
      facts = {
        ...ex,
        ...x.insurance,
        ...(x.insurance.newPremium ? { newFrom: ex.newFrom ?? `${Number(day.slice(0, 4)) + 1}-01-01` } : {}),
      };
    } else if ('investment' in x) {
      // A value for this month and one for 1 January, as someone who looks it up now and then would have.
      const jan = `${day.slice(0, 4)}-01-01` as Day;
      const atJan = await investmentView(c, userId, s.id, { value: 0, valueOn: jan, history: [] }, day);
      const now = await exampleInvestment(c, userId, s.id, day);
      facts = {
        ...now,
        history: atJan.netAtValue ? [{ on: jan, value: Math.round((atJan.netAtValue * 1.04) / 1000) * 1000 }] : [],
        funds: x.funds ?? null,
      };
    } else facts = examplesFor(s.amount, day)[x.type];
    await c.query(
      `INSERT INTO financial_product (user_id, series_id, kind, facts, example) VALUES ($1,$2,$3,$4,true) ON CONFLICT (user_id, series_id) DO NOTHING`,
      [
        userId,
        s.id,
        'investment' in x ? 'investment' : 'insurance' in x ? 'insurance' : 'loan' in x ? 'loan' : 'mortgage',
        JSON.stringify(facts),
      ],
    );
    n++;
  }
  if (p.collateral) {
    const { valuedMonthsAgo, ...h } = p.collateral;
    await c.query(
      `INSERT INTO home_collateral (user_id, name, market_value, valued_on, valuation, woz_value, woz_year, nhg, energy_label, built_year, example)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true) ON CONFLICT (user_id) DO NOTHING`,
      [
        userId,
        h.name,
        h.marketValue,
        addMonths(monthStart(day), -valuedMonthsAgo),
        h.valuation,
        h.wozValue,
        h.wozYear,
        h.nhg,
        h.energyLabel,
        h.builtYear,
      ],
    );
    n++;
  }
  return n;
}

/**
 * The rest of a prototype, once it is loaded and recalculated: what the example user wrote on their
 * patterns, their example products and home, and the nudges about them. Used when an administrator
 * adds a user with example data and when a user starts again with an example.
 */
export async function finishPrototype(c: Client, userId: string, p: Prototype, day: Day, recompute: Recompute) {
  if (
    (await sampleDetails(c, userId, p, day)) +
    (p.products?.length || p.collateral ? await sampleProducts(c, userId, p, day) : 0)
  ) {
    await recompute(c, userId, day, { type: 'settings', detail: { products: 'example' } });
    await warnMortgages(c, userId, day);
    await warnInsurance(c, userId, day);
    await warnLoans(c, userId, day);
  }
  // After the example user's own details, so the nudge says what the payment is for.
  await warnEndingPatterns(c, userId, day);
}
