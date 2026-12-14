import type { CalcExample, ExampleData } from '@patpfm/api-contract';
import { addDays, addMonths, type Day } from './dates.js';
import { tx, type Client } from './db.js';
import { finishPrototype, loadPrototype, prototype } from './prototypes.js';
import type { Recompute } from './recompute-types.js';

/** The first day of bank data an example person has, counted back from today; `'none'`: no bank data yet. */
export function exampleSince(data: ExampleData, today: Day): Day | 'none' | undefined {
  switch (data) {
    case 'two_years':
      return undefined;
    case 'six_months':
      return addMonths(today, -6);
    case 'two_months':
      return addMonths(today, -2);
    case 'three_weeks':
      return addDays(today, -20);
    case 'none':
      return 'none';
  }
}

/** A user who is trying something on an example person right now: one at a time each. */
const busy = new Set<string>();

export class ExampleBusy extends Error {}

/**
 * Makes up an example person in a transaction of its own, gives `fn` their id, and takes them away
 * again: nothing of them is ever committed, so no one else sees them, and they never get a nudge or a
 * push. Their data is the example data of a prototype, cut to how much bank data they have, and worked
 * out as for a real user, so every block reads them the way it would read someone in that situation.
 * One at a time for each user who asks, as it takes a moment.
 */
export async function onExample<T>(
  forUser: string,
  example: CalcExample,
  today: Day,
  recompute: Recompute,
  fn: (c: Client, exampleUser: string) => Promise<T>,
): Promise<T> {
  const p = prototype(example.person);
  if (!p) throw new Error(`No example person ${example.person}`);
  if (busy.has(forUser)) throw new ExampleBusy('Still trying the previous change');
  busy.add(forUser);
  try {
    return await tx(async (c) => {
      await c.query('SAVEPOINT example');
      try {
        const id: string = (
          await c.query(`INSERT INTO app_user (display_name) VALUES ($1) RETURNING id`, [`Example: ${p.name}`])
        ).rows[0].id;
        const since = exampleSince(example.data, today);
        await loadPrototype(c, id, p, today, since);
        // Worked out as after a change, not as a new day: the once-a-day work (scheduled rules, measures,
        // payments due) only sends nudges and asks the bank, and none of that is for an example person.
        await recompute(c, id, today, { type: 'settings', detail: { example: true } });
        if (since !== 'none') await finishPrototype(c, id, p, today, recompute);
        return await fn(c, id);
      } finally {
        await c.query('ROLLBACK TO SAVEPOINT example');
      }
    });
  } finally {
    busy.delete(forUser);
  }
}
