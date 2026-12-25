/**
 * The API's requests and answers, written once as TypeBox schemas (plain JSON Schema):
 *
 * - the backend registers each route with its schema, which checks what comes in and, in the
 *   tests, what goes out;
 * - the web app takes its types from here (`import type`), so it reads what the backend sends;
 * - `pnpm --filter @patpfm/api-contract openapi` writes the schemas into docs/openapi.yaml.
 *
 * Not every route is here yet: the others are still checked by hand in the backend.
 */
import type { Static, TSchema } from 'typebox';
import { Calculations } from './calculations.js';
import { Afford } from './afford.js';
import { Allowances } from './allowances.js';
import { Merchants } from './merchants.js';
import { Trips } from './trips.js';
import { NetWorth } from './networth.js';
import { Review } from './review.js';
import { Challenges } from './challenges.js';
import { Pots } from './pots.js';
import { Shared } from './sharedview.js';
import { Subscriptions } from './subscriptions.js';
import { Ask } from './ask.js';
import { Transactions } from './transactions.js';
import { Budgets } from './budgets.js';
import { Income } from './income.js';
import { Care } from './care.js';
import { Experiences } from './experience.js';
import { Goals, SetAside } from './goals.js';
import { LifeEvents } from './lifeevents.js';
import { NudgeRules, Nudges } from './nudges.js';
import { Outlook, OutlookStep } from './outlook.js';
import { Products } from './products.js';
import { Reference } from './reference.js';
import type { Route } from './route.js';
import { Session } from './session.js';

export * from './route.js';
export * from './session.js';
export * from './goals.js';
export * from './reference.js';
export * from './products.js';
export * from './lifeevents.js';
export * from './nudges.js';
export * from './outlook.js';
export * from './calculations.js';
export * from './afford.js';
export * from './allowances.js';
export * from './merchants.js';
export * from './trips.js';
export * from './networth.js';
export * from './review.js';
export * from './challenges.js';
export * from './pots.js';
export * from './sharedview.js';
export * from './subscriptions.js';
export * from './ask.js';
export * from './transactions.js';
export * from './budgets.js';
export * from './income.js';
export * from './care.js';
export * from './experience.js';

/** Every route in the contract, by area. */
export const CONTRACT = {
  Session,
  Reference,
  Goals,
  SetAside,
  Products,
  LifeEvents,
  Outlook,
  Nudges,
  NudgeRules,
  Calculations,
  Afford,
  Allowances,
  Merchants,
  Trips,
  NetWorth,
  Review,
  Challenges,
  Pots,
  Shared,
  Subscriptions,
  Ask,
  Transactions,
  Budgets,
  Income,
  OutlookStep,
  Care,
  Experiences,
} as const;

/** The routes of the contract as a list. */
export const contractRoutes = (): Route[] => Object.values(CONTRACT).flatMap((area) => Object.values(area) as Route[]);

/**
 * Fastify's type provider for these schemas, written out so the contract does not depend on
 * Fastify: a route registered with a schema gets `req.body`, `req.params` and its answers typed.
 */
export interface ContractTypes {
  readonly schema: unknown;
  readonly validator: this['schema'] extends TSchema ? Static<this['schema']> : unknown;
  readonly serializer: this['schema'] extends TSchema ? Static<this['schema']> : unknown;
}

/** What a route answers with a status, e.g. `AnswerOf<typeof Goals.list, 200>`. */
export type AnswerOf<
  R extends Route,
  Status extends keyof R['schema']['response'],
> = R['schema']['response'][Status] extends TSchema ? Static<R['schema']['response'][Status]> : never;
/** What a route takes as its body. */
export type BodyOf<R extends Route> = R['schema']['body'] extends TSchema ? Static<R['schema']['body']> : never;
