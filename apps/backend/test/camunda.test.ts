import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { isPermanent, messagesFor, PROCESS, PROCESS_EVENTS, processAgrees } from '../src/camunda.js';

const requestId = '49319ac3-2b0d-4ee0-8e56-595179f37225';

test('a transfer request starts its process, without account numbers or names', () => {
  const [m, ...rest] = messagesFor('transfer.requested', {
    requestId, userId: 'u', purpose: 'payment', fromAccountRef: 'NL00DEMO0000000001', toAccountRef: 'NL18DEMO0123456781', creditorName: 'J. de Vries',
    description: 'Summer trip', amount: 35000, currency: 'EUR', expiresOn: '2026-12-12',
  });
  assert.equal(rest.length, 0);
  assert.equal(m.name, 'transfer.requested');
  assert.equal(m.correlationKey, requestId);
  assert.deepEqual(m.variables, { requestId, purpose: 'payment', amount: 35000, currency: 'EUR', expiresOn: '2026-12-12', scheduled: false });
  const text = JSON.stringify(m);
  for (const secret of ['NL00DEMO', 'NL18DEMO', 'Vries', 'Summer', '"u"']) assert.ok(!text.includes(secret), secret);
});

test('a date of a scheduled payment also tells the scheduled payment process', () => {
  const ms = messagesFor('transfer.requested', { requestId, purpose: 'own_transfer', amount: 1000, currency: 'EUR', scheduledPaymentId: 'k1', dueOn: '2026-12-20' });
  assert.deepEqual(ms.map((m) => [m.name, m.correlationKey]), [['transfer.requested', requestId], ['scheduled_payment.date_requested', 'k1']]);
  assert.equal(ms[0].variables.scheduled, true);
  assert.deepEqual(ms[1].variables, { requestId, dueOn: '2026-12-20' });
});

test('a change of status becomes the message of that status', () => {
  const [m] = messagesFor('transfer.status_changed', { requestId, status: 'rejected', previous: 'accepted', confirmedBy: 'result event', reasonCode: 'INSUFFICIENT_FUNDS' });
  assert.equal(m.name, 'transfer.rejected');
  assert.equal(m.correlationKey, requestId);
  assert.deepEqual(m.variables, { status: 'rejected', confirmedBy: 'result event', reasonCode: 'INSUFFICIENT_FUNDS' });
  assert.deepEqual(messagesFor('transfer.status_changed', { requestId, status: 'requested' }), []);
});

test('bill cover and scheduled payments start and end their processes', () => {
  assert.equal(messagesFor('bill_cover.checked', { coverId: 'c1', outcome: 'covered', requestId, amount: 5000, short: 1200, dueDate: '2026-12-15' })[0].correlationKey, 'c1');
  assert.equal(messagesFor('scheduled_payment.created', { scheduledId: 'k1', amount: 1000, cadence: 'weekly' })[0].name, 'scheduled_payment.created');
  assert.deepEqual(messagesFor('scheduled_payment.ended', { scheduledId: 'k1', status: 'cancelled' })[0].variables, { endStatus: 'cancelled' });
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
  const sent = new Set([
    ...messagesFor('transfer.requested', { requestId, scheduledPaymentId: 'k1' }),
    ...['accepted', 'executed', 'rejected', 'failed', 'expired'].flatMap((status) => messagesFor('transfer.status_changed', { requestId, status })),
    ...messagesFor('bill_cover.checked', { coverId: 'c1' }), ...messagesFor('scheduled_payment.created', { scheduledId: 'k1' }), ...messagesFor('scheduled_payment.ended', { scheduledId: 'k1' }),
  ].map((m) => m.name));
  assert.deepEqual([...inBpmn].sort(), [...sent].sort());
  for (const id of Object.values(PROCESS)) assert.match(xml, new RegExp(`<bpmn:process id="${id}"`));
  // Every service task reports back to the app: the app is the only worker there is.
  const tasks = xml.match(/<bpmn:serviceTask /g)?.length ?? 0;
  const types = [...xml.matchAll(/<zeebe:taskDefinition type="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(types.length, tasks);
  assert.deepEqual([...new Set(types)], ['pfm.report']);
});
