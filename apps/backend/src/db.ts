import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { config } from './config.js';

pg.types.setTypeParser(20, (v) => Number(v)); // bigint: amounts in minor units fit a JS number
pg.types.setTypeParser(1082, (v) => v); // date stays 'YYYY-MM-DD'

// The database counts in the app's time zone too, so current_date and a timestamp cast to a date
// give the same day as today() in the code.
export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 10,
  // jit=off: PostgreSQL's JIT compiler took about 185 ms to compile a free to spend query that runs
  // in 15 ms. The queries here are short and for one user, so compiling them never pays off.
  options: `-c TimeZone=${config.timeZone} -c jit=off`,
});
// The database can close a connection the pool is not using (a restart, an administrator ending
// it, a test database that is dropped). The pool has taken it out already and opens a new one when
// needed; without a listener its 'error' event would end the whole process, so it is only reported.
pool.on('error', (e) => console.error(`A database connection the app was not using was closed: ${e.message}`));
export type Client = pg.PoolClient;

export async function tx<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

/** The part of a route's reply that a transaction answers with. */
type Answer = { code(statusCode: number): unknown; send(payload?: unknown): unknown };

/**
 * A transaction for a route that answers from inside it. The answer goes out after the commit, so
 * a client that hears "done" finds the change in its next request; with `tx` the reply would leave
 * before the commit. The callback gets a stand-in for the reply that keeps the status and the body;
 * they go to the real reply once the transaction is committed, and not at all when it fails (the
 * error then answers, as anywhere else).
 */
export async function txAnswer<R extends Answer, T>(reply: R, fn: (c: Client, reply: R) => Promise<T>): Promise<T> {
  let status: number | undefined;
  let answer: { payload: unknown } | undefined;
  const standIn = {
    code(statusCode: number) {
      status = statusCode;
      return standIn;
    },
    send(payload?: unknown) {
      answer = { payload };
      return standIn;
    },
  };
  const out = await tx((c) => fn(c, standIn as unknown as R));
  if (!answer) return out;
  if (status !== undefined) reply.code(status);
  return reply.send(answer.payload) as T;
}

/** Changes since the first schema. Every statement can run again safely; they run at each start. */
const UPGRADES = `
  ALTER TABLE app_user ADD COLUMN IF NOT EXISTS refreshed_on date;
  CREATE TABLE IF NOT EXISTS recompute_queue (   -- users waiting to be brought up to date, at most one row per user and kind
      user_id      uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      kind         text NOT NULL CHECK (kind IN ('transaction','daily')),
      transactions int NOT NULL DEFAULT 0,           -- transactions that came in since it was queued
      batch_id     bigint,                           -- the round over all users it belongs to
      due_at       timestamptz NOT NULL,
      version      int NOT NULL DEFAULT 1,           -- goes up when more comes in while it waits or runs
      claimed_at   timestamptz,                      -- a worker is on it
      attempts     int NOT NULL DEFAULT 0,
      failed       boolean NOT NULL DEFAULT false,   -- gave up after several attempts; kept to look at
      last_error   text,
      requested_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, kind)
  );
  CREATE INDEX IF NOT EXISTS recompute_queue_due_idx ON recompute_queue (due_at) WHERE NOT failed;
  CREATE TABLE IF NOT EXISTS recurring_dirty (   -- counterparties with new transactions: pattern detection looks at these only
      user_id     uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      account_id  uuid NOT NULL,
      merchant_id uuid NOT NULL,
      label       text NOT NULL DEFAULT '',     -- without a known merchant: the counterparty's name (see WHO_SQL)
      PRIMARY KEY (user_id, account_id, merchant_id, label)
  );
  CREATE TABLE IF NOT EXISTS allowance_answer (   -- what the user said about an allowance the check showed, per year
      user_id     uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      kind        text NOT NULL CHECK (kind IN ('care','rent','childcare')),
      year        int NOT NULL,
      answer      text NOT NULL CHECK (answer IN ('applied','not_for_me')),
      answered_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, kind, year)
  );
  ALTER TABLE allowance_answer DROP CONSTRAINT IF EXISTS allowance_answer_kind_check;
  ALTER TABLE allowance_answer ADD CONSTRAINT allowance_answer_kind_check CHECK (kind IN ('care','rent','childcare','student_travel','tax_return'));
  ALTER TABLE nudge ADD COLUMN IF NOT EXISTS helpful boolean;
  ALTER TABLE app_user ADD COLUMN IF NOT EXISTS login text;
  ALTER TABLE app_user ADD COLUMN IF NOT EXISTS password_hash text;
  ALTER TABLE recurring_series ADD COLUMN IF NOT EXISTS manual boolean NOT NULL DEFAULT false;
  ALTER TABLE forecast_item ADD COLUMN IF NOT EXISTS label text;
  CREATE INDEX IF NOT EXISTS transaction_tags_idx ON transaction USING gin (tags);
  ALTER TABLE merchant ADD COLUMN IF NOT EXISTS latitude double precision;
  ALTER TABLE merchant ADD COLUMN IF NOT EXISTS longitude double precision;
  ALTER TABLE merchant ADD COLUMN IF NOT EXISTS address text;
  ALTER TABLE merchant ADD COLUMN IF NOT EXISTS city text;
  ALTER TABLE merchant ADD COLUMN IF NOT EXISTS country char(2);
  CREATE TABLE IF NOT EXISTS payment_commitment (      -- announced direct debits and scheduled payment orders
      id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id               uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      kind                  text NOT NULL CHECK (kind IN ('direct_debit','payment_order')),
      external_id           text NOT NULL,
      account_id            uuid NOT NULL REFERENCES account ON DELETE CASCADE,
      counterparty_name     text NOT NULL,
      counterparty_account  text,
      creditor_id           text,
      mandate_id            text,
      description           text,
      amount                bigint NOT NULL,              -- signed; negative = leaves the account
      currency              char(3) NOT NULL,
      due_date              date NOT NULL,                -- the next (or only) date
      cadence               text,                         -- null = once
      end_date              date,
      merchant_id           uuid,
      category_id           uuid,
      status                text NOT NULL DEFAULT 'open' CHECK (status IN ('open','collected','cancelled')),
      replaces_series_id    uuid,                         -- the predicted payment it stands in for, if any
      replaces_amount       bigint,
      replaces_date         date,
      created_at            timestamptz NOT NULL DEFAULT now(),
      updated_at            timestamptz NOT NULL DEFAULT now(),
      UNIQUE (user_id, kind, external_id)
  );
  CREATE INDEX IF NOT EXISTS payment_commitment_open_idx ON payment_commitment (user_id, status, due_date);
  CREATE TABLE IF NOT EXISTS commitment_settlement (    -- which booking paid which commitment
      commitment_id   uuid NOT NULL REFERENCES payment_commitment ON DELETE CASCADE,
      transaction_id  uuid NOT NULL PRIMARY KEY,
      due_date        date NOT NULL,
      booking_date    date NOT NULL,
      settled_at      timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS commitment_settlement_commitment_idx ON commitment_settlement (commitment_id);
  ALTER TABLE forecast_item ADD COLUMN IF NOT EXISTS commitment_id uuid;
  ALTER TABLE forecast_item DROP CONSTRAINT IF EXISTS forecast_item_source_check;
  ALTER TABLE forecast_item ADD CONSTRAINT forecast_item_source_check CHECK (source IN ('recurring','one_off','estimate','direct_debit','payment_order','payment_request','request_in'));
  DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'goal' AND column_name = 'reserved_amount') THEN
      ALTER TABLE goal RENAME COLUMN reserved_amount TO balance;
    END IF;
  END $$;
  ALTER TABLE goal ADD COLUMN IF NOT EXISTS category_id uuid REFERENCES category;
  ALTER TABLE goal ADD COLUMN IF NOT EXISTS start_date date NOT NULL DEFAULT current_date;
  ALTER TABLE goal ADD COLUMN IF NOT EXISTS start_balance bigint NOT NULL DEFAULT 0;
  ALTER TABLE goal ADD COLUMN IF NOT EXISTS last_milestone smallint NOT NULL DEFAULT 0;
  ALTER TABLE goal ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
  UPDATE goal SET target_date = start_date + 365 WHERE target_date IS NULL;
  ALTER TABLE goal ALTER COLUMN target_date SET NOT NULL;
  ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS smooth_bills boolean NOT NULL DEFAULT false;
  CREATE TABLE IF NOT EXISTS payday (                    -- pay yourself first: one row per arrival of the main income
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id         uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      transaction_id  uuid NOT NULL UNIQUE,              -- the income transaction
      pay_date        date NOT NULL,
      income          bigint NOT NULL,
      status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','skipped')),
      plan            jsonb NOT NULL,                    -- [{goalId, name, amount}]: what to move, and after "done" what was moved
      total           bigint NOT NULL,
      decided_at      timestamptz,
      decided_by      text,                              -- you | transfer (seen in the transactions) | next payday
      created_at      timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS payday_user_idx ON payday (user_id, pay_date DESC);
  ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS savings_rate_target smallint NOT NULL DEFAULT 10;
  CREATE TABLE IF NOT EXISTS preference_change (         -- every change to a preference, for the history and for rules
      id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      user_id     uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      key         text NOT NULL,
      old_value   jsonb,
      new_value   jsonb,
      changed_by  text NOT NULL DEFAULT 'you',
      changed_at  timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS preference_change_user_idx ON preference_change (user_id, changed_at DESC);
  ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS rules_added text[] NOT NULL DEFAULT '{}';
  ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS windfall_share smallint NOT NULL DEFAULT 50;
  ALTER TABLE account ADD COLUMN IF NOT EXISTS refreshed_at timestamptz;
  ALTER TABLE account ADD COLUMN IF NOT EXISTS consent_expires_at timestamptz;
  -- Accounts at other banks from before these columns: a consent of 180 days from when the account was added.
  -- Two demo accounts show the other states: one about to end, one ended.
  UPDATE account SET refreshed_at = coalesce(refreshed_at, last_transaction_at, balance_at, created_at),
    consent_expires_at = CASE external_ref WHEN 'NL00DEMO0000000004' THEN now() + interval '9 days' WHEN 'NL00DEMO0000000005' THEN now() - interval '2 days'
                         ELSE greatest(created_at + interval '180 days', now() + interval '30 days') END
    WHERE source = 'psd2' AND consent_expires_at IS NULL;
  CREATE TABLE IF NOT EXISTS care_score (               -- how well the app looks after a user, per day; for the people improving the app
      user_id     uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      day         date NOT NULL,
      total       int NOT NULL,
      parts       jsonb NOT NULL,              -- per question: score and the indicators behind it
      traits      jsonb NOT NULL,              -- characteristics of the user the scores are grouped by
      computed_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, day)
  );
  CREATE TABLE IF NOT EXISTS category_budget (          -- an amount per financial month for a category and everything below it
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id     uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      category_id uuid NOT NULL REFERENCES category,
      amount      bigint NOT NULL CHECK (amount > 0),
      created_at  timestamptz NOT NULL DEFAULT now(),
      updated_at  timestamptz NOT NULL DEFAULT now(),
      UNIQUE (user_id, category_id)
  );
  CREATE TABLE IF NOT EXISTS measure_action (           -- what the user did with a measure's offer, once per period
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id     uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      key         text NOT NULL,                        -- the measure
      period      text NOT NULL,                        -- the period the offer was for
      action      text NOT NULL,                        -- transfer | skip
      amount      bigint NOT NULL DEFAULT 0,
      transfer_id uuid,
      created_at  timestamptz NOT NULL DEFAULT now(),
      UNIQUE (user_id, key, period)
  );
  ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS measures_keys text[] NOT NULL DEFAULT '{}';
  ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS offer_extra_repay boolean NOT NULL DEFAULT true;
  ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS savings_interest_pct numeric(5,2);
  ALTER TABLE measure_action ADD COLUMN IF NOT EXISTS series_id uuid;
  UPDATE budget_settings SET measures_keys = ARRAY['low_balance_ahead','spending_pace','savings_rate_low','goals_underfunded'] WHERE measures_added AND measures_keys = '{}';
  CREATE TABLE IF NOT EXISTS refresh_batch (            -- one round over all users: at start and when the day changes
      id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      cause       text NOT NULL,
      started_at  timestamptz NOT NULL DEFAULT now(),
      duration_ms numeric,
      users       int NOT NULL,
      concurrency int NOT NULL,
      failed      int NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS recompute_run (            -- one recalculation for one user: steps, counters, rules checked
      id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      user_id      uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      batch_id     bigint,
      cause_type   text NOT NULL,
      cause_detail jsonb NOT NULL DEFAULT '{}',
      started_at   timestamptz NOT NULL,
      duration_ms  numeric NOT NULL,
      steps        jsonb NOT NULL,
      stats        jsonb NOT NULL,
      rules        jsonb NOT NULL,
      value_before bigint,
      value_after  bigint
  );
  CREATE INDEX IF NOT EXISTS recompute_run_user_idx ON recompute_run (user_id, id DESC);
  CREATE TABLE IF NOT EXISTS app_setting (              -- settings of the installation as a whole
      key        text PRIMARY KEY,
      value      jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS custom_widget (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id        uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      calculation_id uuid NOT NULL REFERENCES calculation ON DELETE CASCADE,
      screen         text NOT NULL,
      title          text NOT NULL,
      body           text NOT NULL DEFAULT '',
      visual         text NOT NULL,
      fields         jsonb NOT NULL DEFAULT '{}',
      show_when      text,
      created_at     timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS custom_widget_user_idx ON custom_widget (user_id, screen);
  ALTER TABLE recurring_series ADD COLUMN IF NOT EXISTS day_of_month smallint;
  ALTER TABLE recurring_series ADD COLUMN IF NOT EXISTS day_rule text NOT NULL DEFAULT 'none';
  ALTER TABLE recurring_series ADD COLUMN IF NOT EXISTS next_nominal date;
  ALTER TABLE forecast_item ADD COLUMN IF NOT EXISTS nominal_date date;
  ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS fin_month_mode text NOT NULL DEFAULT 'income';
  ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS fin_month_day smallint NOT NULL DEFAULT 1;
  ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS fin_month_shift boolean NOT NULL DEFAULT true;
  ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS income_pattern jsonb;
  ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS fin_month_review jsonb;
  ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS pattern_rule_added boolean NOT NULL DEFAULT false;
  ALTER TABLE outbox ADD COLUMN IF NOT EXISTS topic text;
  ALTER TABLE account ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'internal';
  ALTER TABLE account ADD COLUMN IF NOT EXISTS brand_name text;
  ALTER TABLE account ADD COLUMN IF NOT EXISTS logo_url text;
  ALTER TABLE nudge_rule ADD COLUMN IF NOT EXISTS widget text;
  ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS measures_added boolean NOT NULL DEFAULT false;
  CREATE TABLE IF NOT EXISTS transfer_request (          -- a transfer the app asked the bank to make
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),   -- also the idempotency key on the topic
      user_id          uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      purpose          text NOT NULL,                    -- pay_yourself_first
      payday_id        uuid,
      from_account_id  uuid NOT NULL REFERENCES account,
      to_account_id    uuid REFERENCES account,
      amount           bigint NOT NULL CHECK (amount > 0),
      currency         char(3) NOT NULL,
      description      text,
      status           text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','accepted','executed','rejected','failed','expired')),
      status_reason    text,
      confirmed_by     text,                             -- result event | booking | timeout
      bank_reference   text,
      expires_on       date NOT NULL,                    -- no final outcome by then: given up and reported
      created_at       timestamptz NOT NULL DEFAULT now(),
      updated_at       timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS transfer_request_user_idx ON transfer_request (user_id, created_at DESC);
  CREATE UNIQUE INDEX IF NOT EXISTS transfer_request_one_live ON transfer_request (payday_id) WHERE status IN ('requested','accepted','executed');
  CREATE TABLE IF NOT EXISTS transfer_event (            -- every outcome received, once
      request_id   uuid NOT NULL REFERENCES transfer_request ON DELETE CASCADE,
      event_id     text NOT NULL,
      status       text NOT NULL,
      reason_code  text,
      reason_text  text,
      occurred_at  timestamptz NOT NULL,
      received_at  timestamptz NOT NULL DEFAULT now(),
      payload      jsonb NOT NULL,
      PRIMARY KEY (request_id, event_id)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS app_user_login_key ON app_user (lower(login));
  ALTER TABLE app_user ADD COLUMN IF NOT EXISTS color_theme text NOT NULL DEFAULT 'violet';
  ALTER TABLE app_user ADD COLUMN IF NOT EXISTS color_mode text NOT NULL DEFAULT 'system';
  ALTER TABLE app_user ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'en' CHECK (language IN ('en','nl'));
  ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS cover_bills boolean NOT NULL DEFAULT false;
  ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS cover_from_account uuid REFERENCES account ON DELETE SET NULL;
  ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS cover_lead_days smallint NOT NULL DEFAULT 2 CHECK (cover_lead_days BETWEEN 0 AND 7);
  CREATE TABLE IF NOT EXISTS bill_cover (               -- each time an expected payment did not fit the balance, and what was done
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id          uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      item_key         text NOT NULL,           -- the series or commitment the payment belongs to
      due_date         date NOT NULL,
      name             text NOT NULL,
      amount           bigint NOT NULL,         -- the payment
      short            bigint NOT NULL,         -- what was missing for it
      account_id       uuid NOT NULL REFERENCES account ON DELETE CASCADE,
      from_account_id  uuid REFERENCES account ON DELETE SET NULL,
      outcome          text NOT NULL CHECK (outcome IN ('covered','not_possible')),
      reason           text,                    -- why not: off | no_account | insufficient | same_account | failed
      transfer_id      uuid REFERENCES transfer_request ON DELETE SET NULL,
      created_at       timestamptz NOT NULL DEFAULT now(),
      UNIQUE (user_id, item_key, due_date)
  );
  CREATE INDEX IF NOT EXISTS bill_cover_user_idx ON bill_cover (user_id, created_at DESC);

  -- Paying someone else, not only moving money between your own accounts
  ALTER TABLE transfer_request ALTER COLUMN to_account_id DROP NOT NULL;
  ALTER TABLE transfer_request ADD COLUMN IF NOT EXISTS payee_id uuid;
  ALTER TABLE transfer_request ADD COLUMN IF NOT EXISTS creditor_name text;
  ALTER TABLE transfer_request ADD COLUMN IF NOT EXISTS creditor_ref text;
  ALTER TABLE transfer_request ADD COLUMN IF NOT EXISTS name_check text;
  ALTER TABLE transfer_request ADD COLUMN IF NOT EXISTS confirmed_with text;
  ALTER TABLE transfer_request ADD COLUMN IF NOT EXISTS client_key text;
  CREATE UNIQUE INDEX IF NOT EXISTS transfer_request_client_key ON transfer_request (user_id, client_key) WHERE client_key IS NOT NULL;
  CREATE TABLE IF NOT EXISTS payee (                   -- someone the user pays: the address book of the Pay page
      id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id       uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      name          text NOT NULL,                       -- the name the user gave
      iban          text NOT NULL,                       -- without spaces, upper case, checked (mod 97)
      holder_name   text,                                -- the name the receiving bank knows, when it told us
      name_check    text CHECK (name_check IN ('match','close_match','no_match','not_possible')),
      checked_at    timestamptz,
      last_paid_at  timestamptz,
      created_at    timestamptz NOT NULL DEFAULT now()
  );
  CREATE UNIQUE INDEX IF NOT EXISTS payee_user_iban ON payee (user_id, iban);
  ALTER TABLE payment_commitment ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'bank';
  ALTER TABLE payment_commitment ADD COLUMN IF NOT EXISTS to_account_id uuid REFERENCES account ON DELETE CASCADE;
  ALTER TABLE payment_commitment ADD COLUMN IF NOT EXISTS payee_id uuid;
  ALTER TABLE payment_commitment ADD COLUMN IF NOT EXISTS name_check text;
  ALTER TABLE payment_commitment ADD COLUMN IF NOT EXISTS confirmed_with text;
  ALTER TABLE payment_commitment ADD COLUMN IF NOT EXISTS paused_at timestamptz;
  ALTER TABLE payment_commitment ADD COLUMN IF NOT EXISTS client_key text;
  CREATE UNIQUE INDEX IF NOT EXISTS payment_commitment_client_key ON payment_commitment (user_id, client_key) WHERE client_key IS NOT NULL;
  ALTER TABLE transfer_request ADD COLUMN IF NOT EXISTS commitment_id uuid;
  ALTER TABLE transfer_request ADD COLUMN IF NOT EXISTS due_on date;
  CREATE UNIQUE INDEX IF NOT EXISTS transfer_request_due ON transfer_request (commitment_id, due_on) WHERE commitment_id IS NOT NULL;
  CREATE TABLE IF NOT EXISTS financial_product (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id     uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      series_id   uuid REFERENCES recurring_series ON DELETE CASCADE,
      kind        text NOT NULL CHECK (kind IN ('mortgage','loan','insurance','investment')),
      status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active','dismissed')),
      facts       jsonb NOT NULL DEFAULT '{}',
      example     boolean NOT NULL DEFAULT false,
      created_at  timestamptz NOT NULL DEFAULT now(),
      updated_at  timestamptz NOT NULL DEFAULT now()
  );
  CREATE UNIQUE INDEX IF NOT EXISTS financial_product_series ON financial_product (user_id, series_id);
  ALTER TABLE financial_product ADD COLUMN IF NOT EXISTS simulate jsonb NOT NULL DEFAULT '{"on": false, "mode": "payment"}';
  CREATE TABLE IF NOT EXISTS life_event (
      id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id      uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      kind         text NOT NULL CHECK (kind IN ('home_bought')),
      happened_on  date NOT NULL,
      source       text NOT NULL CHECK (source IN ('told','detected')),
      state        text NOT NULL CHECK (state IN ('asked','confirmed','dismissed')),
      evidence     text,
      created_at   timestamptz NOT NULL DEFAULT now(),
      updated_at   timestamptz NOT NULL DEFAULT now(),
      UNIQUE (user_id, kind, happened_on)
  );
  ALTER TABLE life_event DROP CONSTRAINT IF EXISTS life_event_kind_check;
  ALTER TABLE life_event ADD CONSTRAINT life_event_kind_check CHECK (kind IN ('living_together','home_bought','wedding','baby'));
  ALTER TABLE life_event ADD COLUMN IF NOT EXISTS done text[] NOT NULL DEFAULT '{}';
  ALTER TABLE life_event ADD COLUMN IF NOT EXISTS changes jsonb NOT NULL DEFAULT '{}';
  ALTER TABLE life_event ADD COLUMN IF NOT EXISTS purchase jsonb;
  ALTER TABLE goal ADD COLUMN IF NOT EXISTS life_event_id uuid REFERENCES life_event ON DELETE SET NULL;
  ALTER TABLE goal ADD COLUMN IF NOT EXISTS plan_key text;
  ALTER TABLE forecast_item ADD COLUMN IF NOT EXISTS note text;
  ALTER TABLE recurring_series ADD COLUMN IF NOT EXISTS purpose text;
  ALTER TABLE recurring_series ADD COLUMN IF NOT EXISTS end_date date;
  ALTER TABLE recurring_series ADD COLUMN IF NOT EXISTS end_source text CHECK (end_source IN ('user','bank'));
  ALTER TABLE recurring_series ADD COLUMN IF NOT EXISTS commitment_id uuid;
  ALTER TABLE forecast_item ADD COLUMN IF NOT EXISTS share_id uuid;
  ALTER TABLE transaction ADD COLUMN IF NOT EXISTS shared_out bigint NOT NULL DEFAULT 0;
  ALTER TABLE transaction ADD COLUMN IF NOT EXISTS split_out bigint NOT NULL DEFAULT 0;
  CREATE TABLE IF NOT EXISTS transaction_part (   -- a part of a payment with a category of its own
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id        uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      transaction_id uuid NOT NULL,
      booking_date   date NOT NULL,               -- of the payment, as its key has it
      category_id    uuid NOT NULL REFERENCES category,
      amount         bigint NOT NULL CHECK (amount > 0),
      note           text,
      created_at     timestamptz NOT NULL DEFAULT now(),
      UNIQUE (user_id, transaction_id, category_id)
  );
  CREATE OR REPLACE VIEW spend_slice AS   -- what was spent per category: a payment's own rest, and its parts
    SELECT t.user_id, t.id AS transaction_id, t.account_id, t.booking_date, t.status, t.is_internal_transfer,
           t.description, t.counterparty_name, t.category_id, (-t.amount - t.shared_out - t.split_out) AS spent
      FROM transaction t WHERE t.amount < 0
    UNION ALL
    SELECT t.user_id, t.id, t.account_id, t.booking_date, t.status, t.is_internal_transfer,
           t.description, t.counterparty_name, p.category_id, p.amount
      FROM transaction_part p JOIN transaction t ON t.user_id = p.user_id AND t.id = p.transaction_id AND t.booking_date = p.booking_date;
  CREATE TABLE IF NOT EXISTS trip (   -- a trip: payments on its days get its tag by themselves
      id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id    uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      name       text NOT NULL,
      tag        text NOT NULL,                 -- the name as a tag: what its payments carry
      starts_on  date NOT NULL,
      ends_on    date NOT NULL CHECK (ends_on >= starts_on),
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (user_id, tag)
  );
  CREATE TABLE IF NOT EXISTS trip_left_out (   -- a payment on a trip's days that the user took out of it
      user_id        uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      trip_id        uuid NOT NULL REFERENCES trip ON DELETE CASCADE,
      transaction_id uuid NOT NULL,
      PRIMARY KEY (user_id, trip_id, transaction_id)
  );
  CREATE TABLE IF NOT EXISTS worth_item (   -- something a user owns or owes that the app cannot see: crypto, a car, study debt
      id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id    uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      side       text NOT NULL CHECK (side IN ('asset','debt')),
      type       text NOT NULL,
      name       text NOT NULL,
      amount     bigint NOT NULL CHECK (amount > 0),
      valued_on  date NOT NULL,                 -- the day of the figure: the user's own
      created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS worth_item_user ON worth_item (user_id);
  CREATE TABLE IF NOT EXISTS challenge (   -- something short a user tries with their money: a no-spend weekend, a week under their usual
      id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id    uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      kind       text NOT NULL CHECK (kind IN ('no_spend_weekend','week_under_usual','save_more_each_week')),
      starts_on  date NOT NULL,
      ends_on    date NOT NULL CHECK (ends_on >= starts_on),
      target     bigint,                        -- the amount fixed at the start, in cents; null where the kind has none
      status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active','won','lost','stopped')),
      created_at timestamptz NOT NULL DEFAULT now(),
      ended_at   timestamptz
  );
  CREATE UNIQUE INDEX IF NOT EXISTS challenge_one_running ON challenge (user_id, kind) WHERE status = 'active';
  CREATE INDEX IF NOT EXISTS challenge_user ON challenge (user_id);
  ALTER TABLE goal ADD COLUMN IF NOT EXISTS account_id uuid REFERENCES account ON DELETE SET NULL;  -- the savings account the goal is kept in
  CREATE TABLE IF NOT EXISTS pot (   -- money set apart inside a savings account without a target: a buffer, the taxes
      id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id    uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      account_id uuid NOT NULL REFERENCES account ON DELETE CASCADE,
      name       text NOT NULL,
      balance    bigint NOT NULL DEFAULT 0 CHECK (balance >= 0),   -- what is in it, in cents
      created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS pot_user ON pot (user_id);
  CREATE TABLE IF NOT EXISTS subscription_check (   -- what the user said about a subscription: still used, cancelled
      user_id      uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      series_id    uuid NOT NULL REFERENCES recurring_series ON DELETE CASCADE,
      used         text CHECK (used IN ('yes','no')),
      answered_on  date,
      cancelled_on date,
      PRIMARY KEY (user_id, series_id)
  );
  CREATE TABLE IF NOT EXISTS subscription_trial (   -- a free trial the user wants to be reminded of before it starts to cost money
      id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id    uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      name       text NOT NULL,
      ends_on    date NOT NULL,
      amount     bigint NOT NULL CHECK (amount > 0),   -- what it costs after the trial, in cents
      cadence    text NOT NULL DEFAULT 'monthly' CHECK (cadence IN ('monthly','yearly')),
      created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS subscription_trial_user ON subscription_trial (user_id);
  CREATE TABLE IF NOT EXISTS share_link (   -- two users who show each other the accounts they choose
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      from_user   uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,   -- who asked
      to_user     uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,   -- who was asked
      status      text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','active')),
      created_at  timestamptz NOT NULL DEFAULT now(),
      accepted_at timestamptz,
      CHECK (from_user <> to_user)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS share_link_pair ON share_link (least(from_user, to_user), greatest(from_user, to_user));
  CREATE INDEX IF NOT EXISTS share_link_to ON share_link (to_user);
  CREATE TABLE IF NOT EXISTS share_account (   -- an account one of the two shows in the shared view
      link_id    uuid NOT NULL REFERENCES share_link ON DELETE CASCADE,
      user_id    uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,    -- whose account it is
      account_id uuid NOT NULL REFERENCES account ON DELETE CASCADE,
      PRIMARY KEY (link_id, account_id)
  );
  CREATE TABLE IF NOT EXISTS transaction_receipt (   -- a photo of the receipt with a payment, one per transaction
      user_id        uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      transaction_id uuid NOT NULL,
      content_type   text NOT NULL CHECK (content_type IN ('image/jpeg','image/png','image/webp')),
      image          bytea NOT NULL CHECK (octet_length(image) <= 819200),
      created_at     timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, transaction_id)
  );
  CREATE TABLE IF NOT EXISTS payment_share (
      id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id                 uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      transaction_id          uuid NOT NULL,
      name                    text NOT NULL,
      iban                    text,
      amount                  bigint NOT NULL CHECK (amount > 0),
      note                    text,
      expected_on             date NOT NULL,
      status                  text NOT NULL DEFAULT 'open' CHECK (status IN ('open','paid','forgiven')),
      settled_transaction_id  uuid,
      settled_on              date,
      not_matches             uuid[] NOT NULL DEFAULT '{}',
      created_at              timestamptz NOT NULL DEFAULT now(),
      updated_at              timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS payment_share_user_status ON payment_share (user_id, status);
  CREATE INDEX IF NOT EXISTS payment_share_transaction ON payment_share (transaction_id);
  ALTER TABLE forecast_item ADD COLUMN IF NOT EXISTS request_id uuid;
  CREATE TABLE IF NOT EXISTS request_link (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id     uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,         -- who asks
      share_id    uuid NOT NULL UNIQUE REFERENCES payment_share ON DELETE CASCADE,
      from_name   text NOT NULL,                                               -- the name the asker shows on the request
      status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open','withdrawn')),
      created_at  timestamptz NOT NULL DEFAULT now(),
      updated_at  timestamptz NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS incoming_request (
      id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id              uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,  -- who is asked
      link_id              uuid REFERENCES request_link ON DELETE SET NULL,      -- gone when the asker removed it
      from_user            uuid REFERENCES app_user ON DELETE SET NULL,
      from_name            text NOT NULL,
      iban                 text NOT NULL,
      amount               bigint NOT NULL CHECK (amount > 0),
      what                 text NOT NULL,
      due_on               date NOT NULL,
      status               text NOT NULL DEFAULT 'open' CHECK (status IN ('open','paid','dismissed')),
      paid_transaction_id  uuid,
      paid_on              date,
      tell_sender          boolean NOT NULL DEFAULT false,   -- the asker may see that it is in this app
      created_at           timestamptz NOT NULL DEFAULT now(),
      updated_at           timestamptz NOT NULL DEFAULT now(),
      UNIQUE (user_id, link_id)
  );

  CREATE TABLE IF NOT EXISTS request_mute (
      user_id     uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      from_user   uuid NOT NULL REFERENCES app_user ON DELETE CASCADE,
      from_name   text NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, from_user)
  );
  CREATE TABLE IF NOT EXISTS home_collateral (          -- the home the mortgage is secured on: one per household
      user_id      uuid PRIMARY KEY REFERENCES app_user ON DELETE CASCADE,
      name         text NOT NULL DEFAULT 'Our home',
      market_value bigint NOT NULL CHECK (market_value > 0),
      valued_on    date NOT NULL,
      valuation    text NOT NULL DEFAULT 'own_estimate' CHECK (valuation IN ('appraisal','woz','own_estimate')),
      woz_value    bigint CHECK (woz_value > 0),
      woz_year     int,
      nhg          boolean NOT NULL DEFAULT false,
      energy_label text CHECK (energy_label IN ('A++++','A+++','A++','A+','A','B','C','D','E','F','G')),
      built_year   int,
      example      boolean NOT NULL DEFAULT false,
      updated_at   timestamptz NOT NULL DEFAULT now()
  );
  ALTER TABLE transfer_request ADD COLUMN IF NOT EXISTS process_instance_key text;
  ALTER TABLE outbox ADD COLUMN IF NOT EXISTS camunda_at timestamptz;     -- forwarded to Camunda (or nothing to forward)
  -- The events Camunda gets (PROCESS_EVENTS in camunda/messages.ts). Made again when that list grew.
  DO $i$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'outbox_camunda_waiting' AND indexdef LIKE '%account.consent_stopped%') THEN
      DROP INDEX IF EXISTS outbox_camunda_waiting;
      CREATE INDEX outbox_camunda_waiting ON outbox (id) WHERE camunda_at IS NULL
          AND event_type IN ('transfer.requested','transfer.status_changed','bill_cover.checked','scheduled_payment.created','scheduled_payment.ended',
                             'account.consent_period','account.consent_stopped');
    END IF;
  END $i$;
  -- What the processes in Camunda reported back (job type pfm.report), once per job. Keys are text: they do not fit a JS number.
  CREATE TABLE IF NOT EXISTS process_trace (
      job_key              text PRIMARY KEY,
      process_instance_key text NOT NULL,
      process_id           text NOT NULL,                  -- pfm-transfer-request | pfm-bill-cover | pfm-scheduled-payment | pfm-bank-consent
      element_id           text NOT NULL,
      outcome              text NOT NULL,
      subject_id           uuid,                           -- the transfer request, bill cover, scheduled payment or account it is about
      user_id              uuid,
      variables            jsonb NOT NULL DEFAULT '{}',
      reported_at          timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS process_trace_subject ON process_trace (subject_id, reported_at);
  CREATE TABLE IF NOT EXISTS camunda_parked (                -- outbox events Camunda kept refusing; the relay went on without them
      outbox_id   bigint PRIMARY KEY,
      message     text NOT NULL,
      error       text NOT NULL,
      parked_at   timestamptz NOT NULL DEFAULT now()
  );
  -- A scheduled payment of the app starts and ends as an event, whichever code path changes it.
  CREATE OR REPLACE FUNCTION scheduled_payment_event() RETURNS trigger LANGUAGE plpgsql AS $f$
  BEGIN
    IF NEW.origin <> 'app' OR NEW.kind <> 'payment_order' THEN RETURN NULL; END IF;
    IF TG_OP = 'INSERT' THEN
      INSERT INTO outbox (user_id, topic, event_type, payload) VALUES (NEW.user_id, 'pfm.events.v1', 'scheduled_payment.created',
        jsonb_build_object('scheduledId', NEW.id, 'amount', -NEW.amount, 'currency', NEW.currency, 'firstDate', NEW.due_date, 'cadence', coalesce(NEW.cadence, 'once'),
                           'endDate', NEW.end_date, 'toOwnAccount', NEW.to_account_id IS NOT NULL, 'historical', false));
    ELSIF OLD.status = 'open' AND NEW.status <> 'open' THEN
      INSERT INTO outbox (user_id, topic, event_type, payload) VALUES (NEW.user_id, 'pfm.events.v1', 'scheduled_payment.ended',
        jsonb_build_object('scheduledId', NEW.id, 'status', NEW.status, 'historical', false));
    END IF;
    RETURN NULL;
  END $f$;
  DROP TRIGGER IF EXISTS scheduled_payment_event ON payment_commitment;
  CREATE TRIGGER scheduled_payment_event AFTER INSERT OR UPDATE OF status ON payment_commitment FOR EACH ROW EXECUTE FUNCTION scheduled_payment_event();
  -- A period of permission to read an account at another bank starts (added, renewed, read again) or
  -- stops (the account is no longer read), whichever code path changes it. Times in UTC to the second:
  -- the same text is the process's key on both sides.
  CREATE OR REPLACE FUNCTION account_consent_event() RETURNS trigger LANGUAGE plpgsql AS $f$
  DECLARE fmt CONSTANT text := 'YYYY-MM-DD"T"HH24:MI:SS"Z"';
  BEGIN
    IF NEW.source <> 'psd2' THEN RETURN NULL; END IF;
    IF NEW.status = 'active' AND NEW.consent_expires_at IS NOT NULL
       AND (TG_OP = 'INSERT' OR OLD.status <> 'active' OR OLD.consent_expires_at IS DISTINCT FROM NEW.consent_expires_at) THEN
      INSERT INTO outbox (user_id, topic, event_type, payload) VALUES (NEW.user_id, 'pfm.events.v1', 'account.consent_period',
        jsonb_build_object('accountId', NEW.id, 'expiresAt', to_char(NEW.consent_expires_at AT TIME ZONE 'UTC', fmt),
                           'previousExpiresAt', CASE WHEN TG_OP = 'UPDATE' AND OLD.status = 'active' THEN to_char(OLD.consent_expires_at AT TIME ZONE 'UTC', fmt) END,
                           'historical', false));
    ELSIF TG_OP = 'UPDATE' AND OLD.status = 'active' AND NEW.status <> 'active' AND OLD.consent_expires_at IS NOT NULL THEN
      INSERT INTO outbox (user_id, topic, event_type, payload) VALUES (NEW.user_id, 'pfm.events.v1', 'account.consent_stopped',
        jsonb_build_object('accountId', NEW.id, 'expiresAt', to_char(OLD.consent_expires_at AT TIME ZONE 'UTC', fmt), 'historical', false));
    END IF;
    RETURN NULL;
  END $f$;
  DROP TRIGGER IF EXISTS account_consent_event ON account;
  CREATE TRIGGER account_consent_event AFTER INSERT OR UPDATE OF status, consent_expires_at ON account FOR EACH ROW EXECUTE FUNCTION account_consent_event();
  -- Joint accounts: an account number and a transaction's key from its source are unique per user, so
  -- both holders of a joint account can have it, each with their own copy of the bank's records. Both
  -- keys only get wider: the rows there are already meet them.
  ALTER TABLE account DROP CONSTRAINT IF EXISTS account_external_ref_key;
  DO $j$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'account_user_id_external_ref_key') THEN
      ALTER TABLE account ADD CONSTRAINT account_user_id_external_ref_key UNIQUE (user_id, external_ref);
    END IF;
    IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'transaction_key_pkey') <> 'PRIMARY KEY (user_id, source, external_id)' THEN
      ALTER TABLE transaction_key DROP CONSTRAINT transaction_key_pkey, ADD PRIMARY KEY (user_id, source, external_id);
    END IF;
  END $j$;
  DROP INDEX IF EXISTS account_user_id_idx;
  -- How much of the app a user sees: a group per user, a layout per group, and layouts an administrator makes.
  CREATE TABLE IF NOT EXISTS page_layout (   -- the pages in the menu and the elements per page, in order
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name        text NOT NULL,
      description text NOT NULL DEFAULT '',
      config      jsonb NOT NULL,              -- { nav: [page], pages: { page: [{ id, width, variant }] } }
      created_at  timestamptz NOT NULL DEFAULT now(),
      updated_at  timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS experience_layout (   -- the layout the users of a group get; no row: the one that comes with the app
      experience text PRIMARY KEY CHECK (experience IN ('essentials','guided','planner','expert')),
      layout_id  uuid NOT NULL REFERENCES page_layout ON DELETE CASCADE
  );
  ALTER TABLE app_user ADD COLUMN IF NOT EXISTS experience text CHECK (experience IN ('essentials','guided','planner','expert'));
  ALTER TABLE app_user ADD COLUMN IF NOT EXISTS experience_by text NOT NULL DEFAULT 'app' CHECK (experience_by IN ('app','user','administrator'));
  ALTER TABLE app_user ADD COLUMN IF NOT EXISTS layout_id uuid REFERENCES page_layout ON DELETE SET NULL;
`;
export const upgrade = () => tx((c) => c.query(UPGRADES));

/** Applies the schema on an empty database. Later changes will become numbered migrations. */
export async function migrate() {
  const { rows } = await pool.query(`SELECT to_regclass('public.app_user') AS t`);
  if (rows[0].t) return false;
  const sql = await readFile(config.schemaFile, 'utf8');
  await tx((c) => c.query(sql));
  return true;
}

export async function waitForDb(attempts = 30) {
  for (let i = 0; ; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (e) {
      if (i >= attempts) throw e;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}
