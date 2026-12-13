/**
 * What a recompute is told and gives back, and its signature for a module that has to ask for one
 * without importing it (the bank carried out a payment, someone changed a request to you): that
 * module gets `recompute` passed in by its caller, so the logic never imports the pipeline.
 */
import type { Client } from './db.js';
import type { Day } from './dates.js';

export interface FreeToSpend {
  amount: number;
  perDay: number;
  periodEnd: Day;
  daysLeft: number;
  breakdown: {
    balance: number;
    expectedIncome: number;
    expectedPayments: number;
    dayToDay: number;
    dayToDayPerDay: number;
    goals: number;
    bills: number;
    buffer: number;
  };
}

export interface Cause {
  type: 'transaction' | 'recurring_detected' | 'forecast_missed' | 'day_passed' | 'settings' | 'initial';
  detail?: Record<string, unknown>;
}

export type Recompute = (c: Client, userId: string, today: Day, cause: Cause) => Promise<FreeToSpend>;
