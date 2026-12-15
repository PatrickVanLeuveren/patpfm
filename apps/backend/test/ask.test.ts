/** Ask as pure logic: the days a question is about, the amount in it, and what it asks. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { amountOf, earlier, spanOf, understand } from '../src/ask.js';
import { GLOSSARY } from '../src/glossary.js';

const TODAY = '2026-12-15'; // a Tuesday
const categories = [
  { id: 'groceries', path: 'living.groceries', name: 'Groceries', kind: 'expense' as const },
  { id: 'eating', path: 'leisure.eating_out', name: 'Eating out', kind: 'expense' as const },
  { id: 'transport', path: 'transport', name: 'Transport', kind: 'expense' as const },
  { id: 'public', path: 'transport.public', name: 'Public transport', kind: 'expense' as const },
  { id: 'salary', path: 'income.salary', name: 'Salary', kind: 'income' as const },
];
const what = (q: string) => understand(q, TODAY, categories);
const days = (q: string) => {
  const s = spanOf(` ${q} `, TODAY)?.span;
  return s ? [s.label, s.from, s.to] : null;
};

test('the days a question is about', () => {
  assert.deepEqual(days('today'), ['today', TODAY, TODAY]);
  assert.deepEqual(days('yesterday'), ['yesterday', '2026-12-14', '2026-12-14']);
  assert.deepEqual(days('this week'), ['this week', '2026-12-14', TODAY], 'a week starts on Monday');
  assert.deepEqual(days('last week'), ['last week', '2026-12-07', '2026-12-13']);
  assert.deepEqual(days('this month'), ['this month', '2026-12-01', TODAY]);
  assert.deepEqual(days('last month'), ['last month', '2026-11-01', '2026-11-30']);
  assert.deepEqual(days('this year'), ['this year', '2026-01-01', TODAY]);
  assert.deepEqual(days('last year'), ['last year', '2025-01-01', '2025-12-31']);
  assert.deepEqual(days('in the last 30 days'), ['in the last 30 days', '2026-11-16', TODAY]);
  assert.deepEqual(days('in march'), ['in March 2026', '2026-03-01', '2026-03-31']);
  assert.deepEqual(days('in december'), ['in December 2026', '2026-12-01', TODAY], 'a running month stops today');
  assert.deepEqual(days('in february 2025'), ['in February 2025', '2025-02-01', '2025-02-28']);
  assert.deepEqual(days('in 2025'), ['in 2025', '2025-01-01', '2025-12-31']);
  assert.equal(days('in 2031'), null, 'not a year that lies ahead');
  assert.equal(days('groceries'), null);
  // In January, "in march" is last year's March.
  assert.deepEqual(spanOf(' in march ', '2027-01-10')?.span.from, '2026-03-01');
});

test('an amount in a question', () => {
  assert.equal(amountOf(' can i afford €200 '), 200_00);
  assert.equal(amountOf(' shoes for 89,95 '), 89_95);
  assert.equal(amountOf(' 1.250,50 euro '), 1250_50);
  assert.equal(amountOf(' a new phone '), null);
});

test('what was spent: on a category, at a shop, in all', () => {
  assert.deepEqual(what('What did I spend on groceries last month?'), {
    kind: 'spent',
    span: { label: 'last month', from: '2026-11-01', to: '2026-11-30' },
    categoryId: 'groceries',
    about: '',
  });
  const k = (q: string) => {
    const i = what(q);
    return i.kind === 'spent' ? [i.categoryId, i.about, i.span.label] : [i.kind];
  };
  assert.deepEqual(k('How much on public transport this year?'), ['public', '', 'this year'], 'the longest name wins');
  assert.deepEqual(k('food yesterday'), ['groceries', '', 'yesterday'], 'another word for a category');
  assert.deepEqual(k('How much at Albert Heijn in November?'), [null, 'albert heijn', 'in November 2026']);
  assert.deepEqual(k('How much did I spend?'), [null, '', 'this month'], 'without days: this month');
});

test('the other questions it knows', () => {
  const kind = (q: string) => what(q).kind;
  assert.deepEqual(what('Can I afford €200?'), { kind: 'afford', amount: 200_00 });
  assert.equal(kind('Can I afford a new phone?'), 'free', 'without an amount: what is free');
  assert.equal(kind('How much can I still spend?'), 'free');
  assert.equal(kind('What is my buffer?'), 'free');
  assert.deepEqual(what('How much do I have in savings?'), { kind: 'balance', savings: true });
  assert.deepEqual(what('What is my balance?'), { kind: 'balance', savings: false });
  assert.deepEqual(what('When is my rent due?'), { kind: 'upcoming', income: false, about: 'rent' });
  assert.deepEqual(what('When do I get paid?'), { kind: 'upcoming', income: true, about: '' });
  assert.equal(kind('What are my fixed costs?'), 'fixed');
  assert.equal(kind('How are my goals doing?'), 'goals');
  assert.equal(kind('What came in last month?'), 'income');
  assert.equal(kind('What was my biggest payment this year?'), 'biggest');
});

test('what a term means, unless it is about the user’s own', () => {
  assert.deepEqual(what('What is a direct debit?'), { kind: 'explain', topic: 'a direct debit' });
  assert.deepEqual(what('Why a buffer?'), { kind: 'explain', topic: 'a buffer' });
  assert.deepEqual(what('what is free to spend'), { kind: 'explain', topic: 'free to spend' });
  assert.equal(what('how much is free to spend').kind, 'free');
  for (const g of GLOSSARY) assert.equal(what(`What is ${g.words[0]}?`).kind, 'explain', g.topic);
  assert.equal(new Set(GLOSSARY.map((g) => g.id)).size, GLOSSARY.length, 'each term has an id of its own');
  for (const g of GLOSSARY) assert.match(g.id, /^[a-z-]+$/);
});

test('anything else is a search, and nothing is nothing', () => {
  assert.deepEqual(what('spotify'), { kind: 'search', about: 'spotify', span: null });
  const i = what('jumbo last week');
  assert.deepEqual(
    [i.kind, i.kind === 'search' && i.about, i.kind === 'search' && i.span?.from],
    ['search', 'jumbo', '2026-12-07'],
  );
  assert.equal(what('').kind, 'unknown');
  assert.equal(what('???').kind, 'unknown');
});

test('what a stretch of days is compared with', () => {
  const of = (label: string, from: string, to: string) => earlier({ label, from, to });
  assert.deepEqual(of('last month', '2026-11-01', '2026-11-30'), {
    label: 'the month before',
    from: '2026-10-01',
    to: '2026-10-30',
  });
  assert.deepEqual(of('this month', '2026-12-01', '2026-12-15'), {
    label: 'the month before',
    from: '2026-11-01',
    to: '2026-11-15',
  });
  assert.deepEqual(of('this year', '2026-01-01', '2026-12-15'), {
    label: 'the same days the year before',
    from: '2025-01-01',
    to: '2025-12-15',
  });
  assert.deepEqual(of('last week', '2026-12-07', '2026-12-13'), {
    label: 'the week before',
    from: '2026-11-30',
    to: '2026-12-06',
  });
  assert.equal(of('in the last 90 days', '2026-09-17', '2026-12-15'), null);
});
