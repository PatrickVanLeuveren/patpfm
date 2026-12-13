import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { isPermanent } from '../src/camunda/client.js';
import { JOB_TYPE, messagesFor, PROCESS, PROCESS_EVENTS, processAgrees } from '../src/camunda/messages.js';
import { NUDGES } from '../src/camunda/workers/nudge.js';

const requestId = '49319ac3-2b0d-4ee0-8e56-595179f37225';

test('a transfer request starts its process, without account numbers or names', () => {
  const [m, ...rest] = messagesFor('transfer.requested', {
    requestId,
    userId: 'u',
    purpose: 'payment',
    fromAccountRef: 'NL00DEMO0000000001',
    toAccountRef: 'NL18DEMO0123456781',
    creditorName: 'J. de Vries',
    description: 'Summer trip',
    amount: 35000,
    currency: 'EUR',
    expiresOn: '2026-12-12',
  });
  assert.equal(rest.length, 0);
  assert.equal(m.name, 'transfer.requested');
  assert.equal(m.correlationKey, requestId);
  assert.deepEqual(m.variables, {
    requestId,
    purpose: 'payment',
    amount: 35000,
    currency: 'EUR',
    expiresOn: '2026-12-12',
    scheduled: false,
    escalateAfter: 'PT4H',
  });
  const text = JSON.stringify(m);
  for (const secret of ['NL00DEMO', 'NL18DEMO', 'Vries', 'Summer', '"u"']) assert.ok(!text.includes(secret), secret);
});

test('a date of a scheduled payment also tells the scheduled payment process', () => {
  const ms = messagesFor('transfer.requested', {
    requestId,
    purpose: 'own_transfer',
    amount: 1000,
    currency: 'EUR',
    scheduledPaymentId: 'k1',
    dueOn: '2026-12-20',
  });
  assert.deepEqual(
    ms.map((m) => [m.name, m.correlationKey]),
    [
      ['transfer.requested', requestId],
      ['scheduled_payment.date_requested', 'k1'],
    ],
  );
  assert.equal(ms[0].variables.scheduled, true);
  assert.deepEqual(ms[1].variables, { requestId, dueOn: '2026-12-20' });
});

test('a change of status becomes the message of that status', () => {
  const [m] = messagesFor('transfer.status_changed', {
    requestId,
    status: 'rejected',
    previous: 'accepted',
    confirmedBy: 'result event',
    reasonCode: 'INSUFFICIENT_FUNDS',
  });
  assert.equal(m.name, 'transfer.rejected');
  assert.equal(m.correlationKey, requestId);
  assert.deepEqual(m.variables, { status: 'rejected', confirmedBy: 'result event', reasonCode: 'INSUFFICIENT_FUNDS' });
  assert.deepEqual(messagesFor('transfer.status_changed', { requestId, status: 'requested' }), []);
});

test('the time before an administrator looks at a transfer comes from the settings, and must be a duration', () => {
  const after = (escalateAfter: string) =>
    messagesFor('transfer.requested', { requestId }, { escalateAfter })[0].variables.escalateAfter;
  assert.equal(after('PT10M'), 'PT10M');
  assert.equal(after('P1D'), 'P1D');
  for (const bad of ['4h', '', 'P', 'PT', 'PT4H; drop']) assert.equal(after(bad), 'PT4H', bad);
});

test('a final answer of the bank also closes the task in Tasklist, but only one that is open now', () => {
  for (const status of ['executed', 'rejected', 'failed', 'expired']) {
    const ms = messagesFor('transfer.status_changed', { requestId, status });
    assert.deepEqual(
      ms.map((m) => m.name),
      [`transfer.${status}`, 'transfer.answered'],
      status,
    );
    assert.equal(ms[0].onlyIfWaiting, undefined);
    assert.equal(ms[1].onlyIfWaiting, true);
    assert.equal(ms[1].correlationKey, requestId);
  }
  assert.deepEqual(
    messagesFor('transfer.status_changed', { requestId, status: 'accepted' }).map((m) => m.name),
    ['transfer.accepted'],
  );
});

test('a consent period starts the consent process; a renewal ends the old period and starts the new one', () => {
  const accountId = 'a1',
    old = '2026-12-20T10:00:00Z',
    next = '2027-03-20T10:00:00Z';
  const [m] = messagesFor('account.consent_period', { accountId, expiresAt: old });
  assert.deepEqual(m, {
    name: 'account.consent_period',
    correlationKey: `a1/${old}`,
    variables: { accountId, expiresAt: old, consentKey: `a1/${old}` },
  });
  const renewed = messagesFor('account.consent_period', {
    accountId,
    expiresAt: next,
    previousExpiresAt: old,
    iban: 'NL00DEMO0000000001',
  });
  assert.deepEqual(
    renewed.map((r) => [r.name, r.correlationKey]),
    [
      ['account.consent_renewed', `a1/${old}`],
      ['account.consent_period', `a1/${next}`],
    ],
  );
  assert.deepEqual(renewed[0].variables, { renewedUntil: next });
  assert.ok(!JSON.stringify(renewed).includes('NL00DEMO'));
  // The same date again is no renewal.
  assert.equal(messagesFor('account.consent_period', { accountId, expiresAt: old, previousExpiresAt: old }).length, 1);
  assert.deepEqual(messagesFor('account.consent_stopped', { accountId, expiresAt: old }), [
    { name: 'account.consent_stopped', correlationKey: `a1/${old}`, variables: {} },
  ]);
  assert.deepEqual(messagesFor('account.consent_period', { accountId }), []);
  assert.deepEqual(messagesFor('account.consent_period', { accountId, expiresAt: old, historical: true }), []);
});

test('bill cover and scheduled payments start and end their processes', () => {
  assert.equal(
    messagesFor('bill_cover.checked', {
      coverId: 'c1',
      outcome: 'covered',
      requestId,
      amount: 5000,
      short: 1200,
      dueDate: '2026-12-15',
    })[0].correlationKey,
    'c1',
  );
  assert.equal(
    messagesFor('scheduled_payment.created', { scheduledId: 'k1', amount: 1000, cadence: 'weekly' })[0].name,
    'scheduled_payment.created',
  );
  assert.deepEqual(messagesFor('scheduled_payment.ended', { scheduledId: 'k1', status: 'cancelled' })[0].variables, {
    endStatus: 'cancelled',
  });
});

test('historical events, other events and broken ones become no message', () => {
  assert.deepEqual(messagesFor('bill_cover.checked', { coverId: 'c1', historical: true }), []);
  assert.deepEqual(messagesFor('free_to_spend.updated', { amount: 1 }), []);
  assert.deepEqual(messagesFor('transfer.requested', { purpose: 'payment' }), []);
  assert.ok(!PROCESS_EVENTS.includes('free_to_spend.updated'));
});

test('the process and the app agree on how a transfer ended', () => {
  assert.equal(processAgrees('executed', 'executed'), true);
  assert.equal(processAgrees('executed', 'executed_late'), true);
  assert.equal(processAgrees('expired', 'not_carried_out'), true);
  assert.equal(processAgrees('executed', 'not_carried_out'), false);
  assert.equal(processAgrees('rejected', 'executed'), false);
  assert.equal(processAgrees('requested', null), null);
});

test('only refusals that will not change by trying again are permanent', () => {
  assert.ok(isPermanent(400) && isPermanent(404));
  for (const s of [0, 401, 403, 408, 429, 500, 503]) assert.ok(!isPermanent(s), String(s));
});

test('every message the app sends is one a deployed process waits for, and the other way round', async () => {
  const dir = new URL('../bpmn/', import.meta.url);
  const files = (await readdir(dir)).filter((f) => f.endsWith('.bpmn'));
  const xml = (await Promise.all(files.map((f) => readFile(new URL(f, dir), 'utf8')))).join('\n');
  const inBpmn = new Set([...xml.matchAll(/<bpmn:message id="[^"]+" name="([^"]+)"/g)].map((m) => m[1]));
  const sent = new Set(
    [
      ...messagesFor('transfer.requested', { requestId, scheduledPaymentId: 'k1' }),
      ...['accepted', 'executed', 'rejected', 'failed', 'expired'].flatMap((status) =>
        messagesFor('transfer.status_changed', { requestId, status }),
      ),
      ...messagesFor('bill_cover.checked', { coverId: 'c1' }),
      ...messagesFor('scheduled_payment.created', { scheduledId: 'k1' }),
      ...messagesFor('scheduled_payment.ended', { scheduledId: 'k1' }),
      ...messagesFor('account.consent_period', {
        accountId: 'a1',
        expiresAt: '2027-01-01T00:00:00Z',
        previousExpiresAt: '2026-10-01T00:00:00Z',
      }),
      ...messagesFor('account.consent_stopped', { accountId: 'a1', expiresAt: '2027-01-01T00:00:00Z' }),
    ].map((m) => m.name),
  );
  assert.deepEqual([...inBpmn].sort(), [...sent].sort());
  for (const id of Object.values(PROCESS)) assert.match(xml, new RegExp(`<bpmn:process id="${id}"`));
  // Every service task is one of the app's workers: the app is the only worker there is.
  const tasks = xml.match(/<bpmn:serviceTask /g)?.length ?? 0;
  const types = [...xml.matchAll(/<zeebe:taskDefinition type="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(types.length, tasks);
  assert.deepEqual([...new Set(types)].sort(), Object.values(JOB_TYPE).sort());
  // A nudge task names a nudge the worker knows.
  const nudges = [...xml.matchAll(/<zeebe:header key="nudge" value="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(nudges.length >= 4);
  for (const n of nudges) assert.ok((NUDGES as readonly string[]).includes(n), n);
});

test('every form a user task shows is deployed with the processes', async () => {
  const dir = new URL('../bpmn/', import.meta.url);
  const names = await readdir(dir);
  const xml = (
    await Promise.all(names.filter((f) => f.endsWith('.bpmn')).map((f) => readFile(new URL(f, dir), 'utf8')))
  ).join('\n');
  const forms = await Promise.all(
    names
      .filter((f) => f.endsWith('.form'))
      .map(
        async (f) =>
          JSON.parse(await readFile(new URL(f, dir), 'utf8')) as { id: string; components: { key?: string }[] },
      ),
  );
  const used = [...xml.matchAll(/<zeebe:formDefinition formId="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(used.length > 0);
  assert.deepEqual([...new Set(used)].sort(), forms.map((f) => f.id).sort());
  // The choice the gateway reads after the task.
  assert.ok(forms.some((f) => f.components.some((c) => c.key === 'decision')));
});
