// The film for the bank, third version. Run reset.sh first.
const { make, sleep } = require('./lib2');
(async () => {
  const S = await make('desk', 'rawD');
  const { say, go, tap, t, scrollTo, scrollBy, top, curtain, scene, zoom, hl, type, pick, drag } = S;
  const f = () => S.f();
  const sel = (optionText) => f().locator('select').filter({ has: f().locator('option', { hasText: optionText }) }).first();
  // ── before the film: a payment that waits for the bank
  const pay = await S.api('/payments');
  const cur = pay.accounts.find((a) => a.name === 'Current account'), sav = pay.accounts.find((a) => a.name === 'Savings account');
  const sent = await S.api('/payments', { fromId: cur.id, toAccountId: sav.id, amount: 15000, description: 'To savings', key: require('crypto').randomUUID() });
  S.log.push('prep payment: ' + JSON.stringify(sent).slice(0, 140));
  await S.f().evaluate(() => location.reload()); await sleep(1500); await S.css();
  S.log.length = 1;
  await go('home');
  await curtain(true, 'For the bank', 'You shape the help.', '');
  S.start();

  await scene('b01', '', null, async () => { await sleep(2600); await S.curtainPart('sub', 'Your customers get one number they can trust. This is the part built for you.'); }, 7);
  await curtain(false);

  await scene('b02', 'The admin pages', 'Here you decide what the help is.', async () => {
    await S.pointer(true);
    const nav = f().getByRole('link', { name: 'Calculations' }).first();
    await sleep(500); await zoom(f().getByRole('link', { name: 'Reporting' }).first(), 1.5, 0.08);
    await sleep(2800); await zoom(null);
    await tap(nav, 'nav calc'); await sleep(900);
  });

  await scene('b03', 'Calculations', 'Free to spend is itself a calculation.', async () => {
    await tap(f().locator('xpath=//*[normalize-space(text())="Free to spend"]').first(), 'open fts'); await sleep(1600);
    await zoom(f().locator('.react-flow__node').nth(2), 1.35); await sleep(2200); await zoom(null);
  }, 8);

  const nodes = () => f().locator('.react-flow__node');
  const pal = (l) => f().locator('.palette button').filter({ hasText: new RegExp('^' + l + '$') }).first();
  await scene('b04', 'Build your own', 'Eating out this month, against a usual month.', async () => {
    await go('calculations'); await sleep(400); await tap(t('+ New calculation'), 'new calc'); await sleep(800);
    await tap(pal('Spending'), 'pal spending', { after: 300 }); await tap(pal('Spending'), 'pal spending 2', { after: 300 }); await tap(pal('A − B'), 'pal minus', { after: 300 });
    // move the result block down, out of the row
    const head = await S.at(nodes().nth(2).locator('[data-block-title]')); await drag(head, { x: head.x - 150, y: head.y + 330 }, 600);
    await zoom(nodes().nth(1), 1.25, 0.42);
    const cat = async (i) => { await tap(nodes().nth(i).locator('details.multi summary'), 'cat open ' + i, { noScroll: true, after: 300 }); await tap(nodes().nth(i).locator('.multi-list label', { hasText: 'Eating out' }).locator('input'), 'cat eat ' + i, { after: 300 }); await nodes().nth(i).locator('details.multi').evaluate((d) => { d.open = false; }); await sleep(250); };
    await pick(nodes().nth(0).locator('select').first(), 'this_financial_month', 'period 1'); await cat(0);
    await pick(nodes().nth(1).locator('select').first(), 'avg_3_months', 'period 2'); await cat(1);
  });

  await scene('b05', 'No formulas, no code', 'Connect the blocks. The result is there while you build.', async () => {
    const tg = nodes().nth(2).locator('.react-flow__handle.target');
    await drag(await S.at(nodes().nth(0).locator('.react-flow__handle.source')), await S.at(tg.nth(0)), 700);
    await drag(await S.at(nodes().nth(1).locator('.react-flow__handle.source')), await S.at(tg.nth(1)), 700);
    await tap(nodes().nth(2).getByText('Make result'), 'make result', { noScroll: true });
    S.log.push('edges: ' + (await f().locator('.react-flow__edge').count()));
    await sleep(900); await zoom(null);
    await type(f().locator('input.name'), 'Eating out vs usual', 'calc name', 35);
    await tap(f().locator('.editor-bar button.primary'), 'save calc'); await sleep(700);
  });

  await scene('b06', 'Works for every customer', 'Try it on an example person.', async () => {
    await pick(sel('your own data'), { label: 'Studying, living with parents' }, 'who'); await sleep(2600);
    const much = f().locator('select').filter({ has: f().locator('option', { hasText: /weeks/i }) }).first();
    const opts = await much.locator('option').allInnerTexts().catch(() => []); const w = opts.find((x) => /week/i.test(x));
    if (w) await pick(much, { label: w }, 'much'); else S.log.push('no weeks option: ' + opts.join(','));
    await sleep(2500);
  });

  await scene('b07', 'From calculation to nudge', 'A rule: when, if, what to say, what to offer.', async () => {
    await go('nudges/rules'); await sleep(500); await tap(t('+ New rule'), 'new rule'); await sleep(800);
    const name = f().getByPlaceholder('e.g. Eating out is getting pricey');
    await zoom(name, 1.3, 0.3); await type(name, 'Eating out above usual', 'rule name', 40);
    await pick(sel('A transaction comes in'), { label: 'A transaction comes in' }, 'when');
    await tap(t('+ Add a condition'), 'add cond', { noScroll: true }); await sleep(300);
    const calcSel = sel('Spending vs last month');
    await zoom(calcSel, 1.3, 0.45); await pick(calcSel, { label: 'Eating out vs usual' }, 'cond calc'); await pick(sel('is at least'), { label: 'is more than' }, 'cond op'); await sleep(300);
    const title = f().getByPlaceholder('Heads up: {{value}} left until payday');
    await zoom(title, 1.3, 0.4); await type(title, 'Eating out: {{value}} above usual', 'title', 28);
    await type(f().locator('textarea').first(), 'See where it went this month.', 'body', 28);
    const scr = t('Open a screen', true);
    await zoom(scr, 1.3, 0.5); await tap(scr, 'open a screen', { noScroll: true });
    await pick(sel('How free to spend adds up'), { label: 'Insights' }, 'screen');
    const lbl = f().locator('input:not([type="number"]):not([type="checkbox"])').last();
    await lbl.fill('', { timeout: 2000 }).catch((e) => S.log.push('label clear ' + e.message.slice(0, 60))); await type(lbl, 'See where it went', 'label', 35);
  });

  await scene('b08', 'Tested before anyone sees it', 'Today it stays quiet.', async () => {
    const tryit = t("Try it on today's numbers");
    await zoom(tryit.locator('xpath=..'), 1.25, 0.4); await sleep(3200);
    await zoom(null); await tap(f().getByRole('button', { name: 'Save rule' }), 'save rule'); await sleep(900);
  });

  await scene('b09', 'A payment comes in', 'Sent in as your core banking system would.', async () => {
    await go('admin'); await sleep(600); await scrollTo(t('Data feeds', true), 'start'); await sleep(300);
    const amount = f().getByPlaceholder('12,50');
    await zoom(sel('Payment (money out)'), 1.25, 0.4);
    await type(amount, '48,50', 'amount', 80);
    await type(f().getByPlaceholder('BEA Bakkerij Zon'), 'BEA Restaurant De Kade', 'descr', 45);
    const catSel = sel('Let the app decide'); const co = (await catSel.locator('option').allInnerTexts()).find((x) => /Eating out\s*$/.test(x)) ?? (await catSel.locator('option').allInnerTexts()).find((x) => /Eating out/.test(x)); if (co) await pick(catSel, { label: co }, 'category');
    await tap(f().getByRole('button', { name: 'Send record' }), 'send', { noScroll: true }); await sleep(1800);
    await zoom(null);
  });

  await scene('b10', "On the customer's phone", 'The nudge, with one tap to act.', async () => {
    await S.pointer(false);
    await S.phone(true, 'home'); await sleep(2200);
    await tap(f().getByRole('button', { name: 'See where it went' }).first().or(t('See where it went')).first(), 'nudge button'); await sleep(2200);
    await scrollBy(260, 1500); await sleep(800);
  });
  await S.phone(false);

  await scene('b11', 'Does it work?', 'Sent, and followed, per rule.', async () => {
    await S.pointer(true);
    await go('nudges/rules'); await sleep(900);
    const card = f().locator('xpath=//*[normalize-space(text())="Eating out above usual"]').first();
    await scrollTo(card, 'center'); await zoom(card, 1.6); await sleep(2500); await zoom(null);
  });

  await scene('x02', 'Customers can just ask', 'Answered from their own figures. Nothing leaves your walls.', async () => {
    await S.pointer(false);
    await S.phone(true, 'ask'); await sleep(1200);
    const box = f().getByPlaceholder('What did I spend on groceries last month?'); const ask = f().getByRole('button', { name: 'Ask', exact: true });
    await type(box, 'What did I spend on eating out this month?', 'q1', 32); await tap(ask, 'ask 1', { noScroll: true }); await sleep(2600);
    await type(f().locator('form input').first(), 'What is coming up?', 'q2', 45); await tap(ask, 'ask 2', { noScroll: true }); await sleep(900);
    await f().evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })); await sleep(900);
  });

  await scene('x03', 'Help beyond the account', 'An allowance they may be missing. A tax return worth filing.', async () => {
    await go('home'); await scrollTo(f().getByRole('heading', { name: 'Money you may be missing' }), 'start'); await sleep(3000); await scrollBy(300, 2600);
  });

  await scene('x04', 'A reason to come back', 'A monthly review, trips and challenges.', async () => {
    await go('review'); await sleep(1500); await scrollTo(f().getByRole('heading', { name: 'To share' }), 'start'); await sleep(1700);
    await go('goals'); await scrollTo(f().getByRole('heading', { name: 'Challenges' }), 'start'); await sleep(1200);
  });
  await S.phone(false);

  await scene('x01', 'Care', 'Does the app help? Eleven questions, scored.', async () => {
    await S.pointer(true);
    await go('care'); await sleep(1100); await scrollBy(430, 3200); await sleep(1500); await scrollBy(430, 3200);
  });

  await scene('b13', 'Care', 'Which groups you serve well.', async () => {
    await top(); await tap(t('Who we do well for', true), 'well'); await sleep(700); await scrollBy(360, 3000);
  });

  await scene('b14', 'Reporting', 'Every number a cause, every nudge a reason.', async () => {
    await go('reporting'); await sleep(1200); await scrollBy(420, 3000); await sleep(600);
    await scrollBy(420, 3000);
  });

  await scene('b15', 'Money movement', 'PFM asks your systems. It never holds money.', async () => {
    await go('admin'); await sleep(700); await scrollTo(t('Transfer requests', true), 'start'); await sleep(600);
    await zoom(t('Transfer requests', true), 1.2, 0.15);
    await sleep(4200); await zoom(null);
  });

  await scene('b16', 'Banking, not beside banking', 'Pay, schedule, split a bill: in the same app.', async () => {
    await go('pay'); await sleep(900); await scrollBy(300, 2600);
  });

  await S.pointer(false);
  await curtain(true, 'pfm.', 'You shape the help.', 'Your customers know what they can spend. You know that it helps.');
  await scene('b17', '', null, async () => { await sleep(2500); }, 5);
  const r = await S.done(); console.log(JSON.stringify(r, null, 1));
})();
