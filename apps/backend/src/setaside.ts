/**
 * Two ways to keep money out of reach before it is spent.
 *
 * Pay yourself first: when the main income arrives, the monthly amounts of the savings goals are put
 * in front of the user as one transfer to make, before the month's spending starts.
 *
 * Bill smoothing: quarterly, half-yearly and yearly bills build up a reserve inside free to spend,
 * a little every day, so the month the bill lands looks like any other month.
 */
import type { FastifyInstance } from 'fastify';
import { recompute } from './budget.js';
import { periodEnd } from './calcdata.js';
import { addDays, diffDays, today as todayIs, type Day } from './dates.js';
import { pool, tx, type Client } from './db.js';
import { checkMilestones, goalStatus, loadGoals } from './goals.js';
import { ensureDefaultRules, saveRule, type RuleInput, type Subject } from './nudges.js';
import { confirmByBooking, loadTransfers, requestTransfer, transferAccounts } from './transfers.js';

type Db = Pick<Client, 'query'>;
const eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });
const money = (cents: number) => eur.format(cents / 100);
const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);

// ---- Bill smoothing ------------------------------------------------------------------------------

/** Bills that come less often than monthly: length of their cycle in days, and how many fit in a year. */
export const LONG_CYCLES: Record<string, { days: number; perYear: number }> = { quarterly: { days: 91, perYear: 4 }, half_yearly: { days: 182, perYear: 2 }, yearly: { days: 365, perYear: 1 } };

export interface Bill { id: string; name: string; amount: number; cadence: string; next: Day | null }
export interface SmoothedBill extends Bill {
  /** The share of the bill per month. */
  monthly: number;
  /** What should be put by today: the bill times the part of its cycle that has passed. */
  reserve: number;
  /** Due before the next income: free to spend already counts the whole bill, so nothing is reserved on top. */
  dueThisPeriod: boolean;
  daysToNext: number | null;
}

/** Pure: how much of each bill should be set aside by today. */
export function smoothBills(bills: Bill[], today: Day, periodEnds: Day): SmoothedBill[] {
  return bills.map((b) => {
    const cycle = LONG_CYCLES[b.cadence];
    const daysToNext = b.next ? diffDays(b.next, today) : null;
    // Without a known date, or past it, the whole amount should be ready.
    const passed = daysToNext === null ? 1 : Math.min(1, Math.max(0, 1 - daysToNext / cycle.days));
    return { ...b, monthly: Math.round((b.amount * cycle.perYear) / 12), reserve: Math.round(b.amount * passed), dueThisPeriod: b.next === null || b.next < periodEnds, daysToNext };
  });
}

export async function loadBills(c: Db, userId: string, today: Day): Promise<SmoothedBill[]> {
  const rows = (await c.query(
    `SELECT s.id, CASE WHEN s.manual THEN s.label ELSE coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'A bill') END AS name,
            abs(s.amount_expected)::float8 AS amount, s.cadence, s.next_expected AS next
     FROM recurring_series s JOIN account a ON a.id = s.account_id AND a.in_free_to_spend LEFT JOIN merchant m ON m.id = s.merchant_id
     WHERE s.user_id = $1 AND s.status = 'active' AND s.direction = 'out' AND s.cadence = ANY($2) ORDER BY s.next_expected NULLS FIRST, 2`,
    [userId, Object.keys(LONG_CYCLES)])).rows as Bill[];
  return smoothBills(rows, today, await periodEnd(c, userId, today));
}

export const smoothingOn = async (c: Db, userId: string) =>
  !!(await c.query(`SELECT smooth_bills FROM budget_settings WHERE user_id = $1`, [userId])).rows[0]?.smooth_bills;

/** What free to spend keeps apart for bills that are not due yet; 0 while smoothing is switched off. */
export async function billReserve(c: Db, userId: string, today: Day): Promise<number> {
  if (!(await smoothingOn(c, userId))) return 0;
  return (await loadBills(c, userId, today)).filter((b) => !b.dueThisPeriod).reduce((t, b) => t + b.reserve, 0);
}

// ---- Pay yourself first --------------------------------------------------------------------------

export interface PlanLine { goalId: string; name: string; amount: number }

/** What to move on payday: each goal's monthly amount, never more than what it still needs. */
export async function paydayPlan(c: Db, userId: string, today: Day): Promise<PlanLine[]> {
  return (await loadGoals(c, userId))
    .map((g) => ({ goalId: g.id, name: g.name, amount: Math.min(g.monthlyReservation, goalStatus(g, today).remaining) }))
    .filter((l) => l.amount > 0);
}

/** The latest payday decides whether the goal amounts still have to be kept apart in free to spend. */
export async function latestPayday(c: Db, userId: string) {
  return (await c.query(
    `SELECT id, pay_date AS "payDate", income::float8 AS income, status, plan, total::float8 AS total, decided_at AS "decidedAt", decided_by AS "decidedBy"
     FROM payday WHERE user_id = $1 ORDER BY pay_date DESC, created_at DESC LIMIT 1`, [userId])).rows[0] as
    { id: string; payDate: Day; income: number; status: 'open' | 'done' | 'skipped'; plan: PlanLine[]; total: number; decidedAt: string | null; decidedBy: string | null } | undefined;
}

/** Adds the planned amounts to the goals and closes the payday. */
async function settle(c: Client, userId: string, paydayId: string, plan: PlanLine[], status: 'done' | 'skipped', by: 'you' | 'transfer') {
  if (status === 'done')
    for (const l of plan) await c.query(`UPDATE goal SET balance = balance + $3 WHERE user_id = $1 AND id = $2 AND status = 'active'`, [userId, l.goalId, l.amount]);
  await c.query(`UPDATE payday SET status = $2, plan = $3, total = $4, decided_at = now(), decided_by = $5 WHERE id = $1`,
    [paydayId, status, JSON.stringify(plan), plan.reduce((t, l) => t + l.amount, 0), by]);
}

/** A transfer for this payday was executed: add the planned amounts to the goals, once. */
export async function closePaydayByTransfer(c: Client, userId: string, paydayId: string, today: Day): Promise<boolean> {
  const p = (await c.query(`SELECT plan FROM payday WHERE user_id = $1 AND id = $2 AND status = 'open' FOR UPDATE`, [userId, paydayId])).rows[0];
  if (!p) return false;
  await settle(c, userId, paydayId, p.plan, 'done', 'transfer');
  await checkMilestones(c, userId, today);
  return true;
}

/**
 * Runs in every recalculation, before free to spend is worked out. Opens a payday when the main income
 * has just arrived, and closes an open one by itself when a transfer to an own account of at least the
 * planned amount shows up. Returns the new payday as the subject for the "income comes in" rules.
 */
export async function trackPayday(c: Client, userId: string, today: Day): Promise<Subject | null> {
  const open = await latestPayday(c, userId);
  if (open?.status === 'open' && open.total > 0) {
    const moved = Number((await c.query(
      `SELECT coalesce(sum(-t.amount), 0)::float8 AS v FROM transaction t JOIN account a ON a.id = t.account_id AND a.in_free_to_spend
       WHERE t.user_id = $1 AND t.is_internal_transfer AND t.amount < 0 AND t.booking_date >= $2`, [userId, open.payDate])).rows[0].v);
    if (moved >= open.total) {
      await closePaydayByTransfer(c, userId, open.id, today);
      await confirmByBooking(c, userId, open.id, today); // a requested transfer is hereby confirmed, result event or not
    }
  }
  // The main income is the largest active incoming pattern; a backfill never opens a payday.
  const income = (await c.query(
    `SELECT t.id, t.booking_date AS day, t.amount::float8 AS amount FROM transaction t
     WHERE t.user_id = $1 AND t.amount > 0 AND NOT t.is_historical AND t.status = 'booked' AND t.booking_date >= $2
       AND t.recurring_series_id = (SELECT id FROM recurring_series WHERE user_id = $1 AND direction = 'in' AND status = 'active' ORDER BY amount_expected DESC LIMIT 1)
       AND NOT EXISTS (SELECT 1 FROM payday p WHERE p.transaction_id = t.id)
     ORDER BY t.booking_date DESC LIMIT 1`, [userId, addDays(today, -5)])).rows[0];
  if (!income) return null;
  const plan = await paydayPlan(c, userId, today);
  if (!plan.length) return null; // nothing to move: ask again once a goal has a monthly amount
  const total = plan.reduce((t, l) => t + l.amount, 0);
  // An earlier payday that was never answered is closed as skipped: its month has passed.
  await c.query(`UPDATE payday SET status = 'skipped', decided_at = now(), decided_by = 'next payday' WHERE user_id = $1 AND status = 'open'`, [userId]);
  const id = (await c.query(`INSERT INTO payday (user_id, transaction_id, pay_date, income, plan, total) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [userId, income.id, income.day, income.amount, JSON.stringify(plan), total])).rows[0].id as string;
  const bills = await loadBills(c, userId, today);
  return {
    id, name: 'Payday', amount: income.amount, date: income.day,
    vars: { income: money(income.amount), set_aside: money(total), goals: plan.map((l) => l.name).join(', '), goal_count: String(plan.length),
      bills_per_month: money(bills.reduce((t, b) => t + b.monthly, 0)), left_after: money(income.amount - total) },
  };
}

/** The example rule for pay yourself first; added once, with the first payday. */
export const PAYDAY_RULE: RuleInput = {
  name: 'Pay yourself first', trigger: { type: 'event', event: 'income_received' }, condition: null, firingMode: 'level', cooldownDays: 0,
  message: { title: 'Payday 💸 Move {{set_aside}} to your goals first', body: 'Your {{income}} is in. Set aside {{set_aside}} for {{goals}} now, and spend what is left without the guilt. Tick it off under Goals.' },
};
export async function ensureSetAsideExample(c: Client, userId: string) {
  const has = (await c.query(
    `SELECT 1 FROM nudge_rule r JOIN nudge_rule_version v ON v.rule_id = r.id WHERE r.owner_user_id = $1 AND v.trigger_event = 'income_received' LIMIT 1`, [userId])).rowCount;
  if (has) return;
  await ensureDefaultRules(c, userId);
  await saveRule(c, userId, null, PAYDAY_RULE);
}

// ---- API -----------------------------------------------------------------------------------------

export async function setAsideRoutes(api: FastifyInstance) {
  /** Everything the "set aside" part of the Goals screen shows. */
  api.get('/api/set-aside', async (req) => {
    const today = todayIs();
    const bills = await loadBills(pool, req.userId, today);
    const smoothing = await smoothingOn(pool, req.userId);
    const last = await latestPayday(pool, req.userId);
    const plan = await paydayPlan(pool, req.userId, today);
    const goals = (await loadGoals(pool, req.userId)).map((g) => ({ g, s: goalStatus(g, today) })).filter((x) => x.s.remaining > 0)
      .map(({ g, s }) => ({ id: g.id, name: g.name, monthly: g.monthlyReservation, neededPerMonth: s.neededPerMonth }));
    const { from, to } = await transferAccounts(pool, req.userId);
    return {
      payday: last ?? null,
      transfer: last ? (await loadTransfers(pool, req.userId, last.id))[0] ?? null : null,
      transferFrom: from?.name ?? null, transferTo: to?.name ?? null,
      nextIncome: await periodEnd(pool, req.userId, today),
      plan, planTotal: plan.reduce((t, l) => t + l.amount, 0), goals,
      bills: { smoothing, items: bills, monthly: bills.reduce((t, b) => t + b.monthly, 0), shouldHold: bills.reduce((t, b) => t + b.reserve, 0),
        reserved: smoothing ? bills.filter((b) => !b.dueThisPeriod).reduce((t, b) => t + b.reserve, 0) : 0 },
    };
  });

  /** Switches bill smoothing on or off. */
  api.patch('/api/set-aside', async (req, reply) => {
    const b = (req.body ?? {}) as { smoothBills?: unknown };
    if (typeof b.smoothBills !== 'boolean') return reply.code(400).send({ error: 'smoothBills must be true or false' });
    return tx(async (c) => {
      await c.query(`INSERT INTO budget_settings (user_id, smooth_bills) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET smooth_bills = EXCLUDED.smooth_bills`, [req.userId, b.smoothBills]);
      const fts = await recompute(c, req.userId, todayIs(), { type: 'settings', detail: { smoothBills: b.smoothBills } });
      return { ok: true, freeToSpend: fts.amount };
    });
  });

  /** Answers an open payday: `done` adds the amounts to the goals (optionally changed per goal), `skip` lets this month pass. */
  api.post('/api/set-aside/payday/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as { action?: string; amounts?: Record<string, unknown> };
    if (b.action !== 'done' && b.action !== 'skip' && b.action !== 'transfer') return reply.code(400).send({ error: 'Choose done, skip or transfer' });
    return tx(async (c) => {
      const p = isUuid(id) ? (await c.query(`SELECT id, plan FROM payday WHERE user_id = $1 AND id = $2 AND status = 'open' FOR UPDATE`, [req.userId, id])).rows[0] : null;
      if (!p) return reply.code(404).send({ error: 'This payday is already answered' });
      let plan = p.plan as PlanLine[];
      if (b.action === 'done' && b.amounts) {
        for (const l of plan) {
          const v = b.amounts[l.goalId];
          if (v !== undefined && !(Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= 1e12)) return reply.code(400).send({ error: `Fill in an amount for ${l.name} (0 or more)` });
        }
        plan = plan.map((l) => ({ ...l, amount: (b.amounts![l.goalId] as number | undefined) ?? l.amount }));
      }
      const today = todayIs();
      if (b.action === 'transfer') {
        // Ask the bank to move it. The payday stays open until the outcome is known.
        const total = plan.reduce((t, l) => t + l.amount, 0);
        const r = await requestTransfer(c, req.userId, { purpose: 'pay_yourself_first', paydayId: id, amount: total, description: `Savings goals: ${plan.map((l) => l.name).join(', ')}`.slice(0, 140) }, today);
        return 'error' in r ? reply.code(409).send(r) : reply.code(202).send({ ok: true, transferId: r.id, status: 'requested' });
      }
      const busy = (await c.query(`SELECT 1 FROM transfer_request WHERE payday_id = $1 AND status IN ('requested','accepted')`, [id])).rowCount;
      if (busy) return reply.code(409).send({ error: 'A transfer for this payday is under way. Wait for its outcome.' });
      await settle(c, req.userId, id, plan, b.action === 'done' ? 'done' : 'skipped', 'you');
      const nudges = b.action === 'done' ? await checkMilestones(c, req.userId, today) : 0;
      const fts = await recompute(c, req.userId, today, { type: 'settings', detail: { payday: id, action: b.action } });
      return { ok: true, nudges, freeToSpend: fts.amount };
    });
  });
}
