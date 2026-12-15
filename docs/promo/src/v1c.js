// The film for customers, third version. Run reset.sh first.
const { make, sleep, eur } = require('./lib2');
const fs = require('fs');
(async () => {
  const S = await make('phone', 'rawC');
  const { go, tap, t, scrollTo, scrollBy, top, curtain, scene, type, pick, user } = S;
  const f = () => S.f();
  const sw = (txt) => f().locator('xpath=//*[contains(text(),"' + txt + '")]/following::*[self::input[@type="checkbox"] or @role="switch"][1]').first();
  // ── before the film: a pattern the app is not sure about, and a second salary for the renting couple
  const feed = (b) => S.api('/feeds/transactions', b);
  S.log.push('prep demo: ' + JSON.stringify(await feed(JSON.parse(fs.readFileSync(__dirname + '/prep-demo.json', 'utf8')))).slice(0, 120));
  S.log.push('prep tags: ' + (await require('./preptags.js')(S.api)).length);
  S.log.push('prep new: ' + JSON.stringify(await require('./prepnew.js')(S.api)).slice(0, 300));
  const trip = (await S.api('/trips'))[0];
  await S.api('/login', { name: 'couple-renting', password: 'demo-couple-renting-pw' });
  const ref = (await S.api('/feeds')).accounts[0].ref;
  const recs = [];
  for (let m = 7; m <= 11; m++) { const mm = String(m).padStart(2, '0'); recs.push({ transactionId: `zg-${m}`, accountRef: ref, bookingDate: `2026-${mm}-23`, amount: 265000, description: `SALARIS 2026-${mm} ZORGGROEP WEST`, counterpartyName: 'Zorggroep West' }, { transactionId: `zgo-${m}`, accountRef: ref, bookingDate: `2026-${mm}-24`, amount: -265000, description: 'Naar gezamenlijke spaarrekening', counterpartyName: 'Spaarrekening samen' }); }
  await feed({ backfill: true, records: recs });
  S.log.push('prep couple: ' + JSON.stringify(await feed({ records: [{ transactionId: 'zg-live', accountRef: ref, bookingDate: (await S.api('/me')).today, amount: -450, description: 'BEA Bakkerij Zon' }] })).slice(0, 120));
  await S.api('/login', { password: 'demo' });
  await f().evaluate(() => location.reload()); await sleep(1600); await S.css();
  const home = await S.api('/home');
  const balance = home.accounts.find((a) => a.name === 'Current account').balance;
  S.log.length = 4;
  await go('home');
  await curtain(true, 'Your banking app says', eur(balance), '');
  S.start();

  await scene('c01', '', null, async () => {
    await sleep(2300);
    await S.curtainPart('lbl', 'PFM says'); S.curtainPart('big', eur(home.freeToSpend.amount)); await S.curtainPart('sub', 'free to spend until payday');
  }, 6.5);
  await curtain(false);

  const card = () => t('FREE TO SPEND', true).or(t('Free to spend', true)).first();
  await scene('c02', 'Free to spend', 'One number. Until payday, and per day.', async () => {
    await scrollTo(f().locator('xpath=//*[contains(text(),"a day")]').first(), 'center', -40); await S.fts();
  });

  await scene('c03', 'How it is built', 'Balance + income − bills − everyday spending − buffer.', async () => {
    await scrollTo(t('How we got there'), 'start'); await sleep(2600);
    await tap(t('Steps', true), 'steps'); await sleep(2200); await tap(t('Per day', true), 'perday'); await sleep(1200);
  });

  await scene('c04', 'Nothing hidden', 'The payments behind every line.', async () => {
    await tap(t('Open it up'), 'openitup'); await sleep(700); await scrollBy(560, 2200);
  }, 5);

  await scene('m01', 'In plain words', 'A word you don\'t know, explained on the spot.', async () => {
    await go('home'); await scrollTo(t('How we got there'), 'start'); await tap(t('List', true), 'list'); await sleep(600); await scrollTo(f().locator('[data-term="buffer"]').first(), 'center', 120); await sleep(600);
    await tap(f().locator('[data-term="buffer"] .term-ask').first(), 'term', { noScroll: true }); await sleep(2600); await S.shot('m01');
    await tap(f().locator('.term-text button.link').first(), 'term close', { noScroll: true }).catch(() => {});
  });

  await scene('c05', 'Your financial month', 'From payday to payday, on banking days.', async () => {
    await go('home'); await scrollTo(t('Your financial month runs'), 'center'); await sleep(900);
    await tap(f().getByText('Change', { exact: true }).first(), 'change'); await sleep(1500);
    await scrollTo(t('moved from').first(), 'center'); await sleep(600);
  });

  await scene('c06', 'When your income changes', 'No single payday any more? PFM says so, and suggests a fixed day.', async () => {
    await S.fts(false);
    await user('couple-renting', 'demo-couple-renting-pw'); await S.shot('c06a'); await sleep(1500);
    await tap(f().getByRole('button', { name: 'See your financial month' }).first().or(t('See your financial month')).first(), 'see fin month'); await sleep(1500); await S.shot('c06b');
    await scrollTo(t('Before').first(), 'center').catch(() => {}); await sleep(2000);
  });

  await scene('c07', 'Looking ahead', 'Your balance, predicted day by day.', async () => {
    await user('', 'demo'); await S.fts();
    await go('outlook'); await scrollTo(t('Projected balance'), 'start'); await sleep(900);
  });

  await scene('c08', 'Looking ahead', 'Every prediction shows its basis.', async () => {
    await tap(t('Employer BV · Thu 24 Dec'), 'pred'); await sleep(900); await scrollBy(380, 1500);
  }, 5);

  await scene('n1', 'Looking ahead', 'Where your balance is heading.', async () => {
    await go('outlook'); await scrollTo(t('Where your balance is heading'), 'start'); await sleep(1500); await scrollBy(260, 1500); await S.shot('n1');
  });

  await scene('m02', 'Can I afford this?', 'Yes, only just, or no. With the lowest balance that follows.', async () => {
    await scrollTo(t('Can I afford this?'), 'start'); await sleep(900);
    await type(f().getByPlaceholder('What is it? e.g. Festival ticket'), 'Festival ticket', 'what', 55);
    await type(f().getByPlaceholder('€ amount'), '180', 'amount', 90);
    await tap(f().getByRole('button', { name: 'Check', exact: true }).first(), 'check'); await sleep(1300);
    await scrollTo(t('Yes, it fits').or(t('Only just')).or(t('No,')).first(), 'start', -60); await S.shot('m02');
  });

  await scene('c09', 'You stay in charge', 'Accept or reject. Pause. Or add your own.', async () => {
    await go('recurring'); await sleep(600);
    await scrollTo(t('Not sure: is this a pattern?'), 'start'); await sleep(900); await S.shot('c09a');
    await tap(f().getByRole('button', { name: 'Accept' }).first(), 'accept'); await sleep(700); await S.fts(); await sleep(500);
    await tap(f().locator('xpath=(//*[normalize-space(text())="StreamMax"])[last()]/following::button[normalize-space()="Pause"][1]').first(), 'pause'); await sleep(900); await S.shot('c09b');
    await top(); await tap(t('+ Add pattern'), 'addpattern'); await sleep(500);
    await type(f().locator('input[placeholder^="Name"]').first(), 'Tennis club', 'pname', 60);
    await type(f().locator('input[placeholder^="Amount"]').first(), '35', 'pamount', 90); await S.shot('c09c');
    await tap(f().getByRole('button', { name: /^(Save|Add)/ }).last(), 'save pattern'); await sleep(900); await S.fts(); await S.shot('c09d');
  });

  await scene('c10', 'Looking back', 'Where your money went, your way.', async () => {
    await go('insights'); await scrollTo(t('Where the money went'), 'start'); await sleep(1500);
    await scrollTo(t('Your month in moments'), 'start'); await sleep(1300); await scrollTo(t('Per financial month'), 'start');
  }, 7);

  await scene('n2', 'Looking back', 'From category to single payment.', async () => {
    await scrollTo(t('Where the money went'), 'start'); await sleep(500);
    await tap(f().locator('xpath=//*[contains(text(),"Leisure")]').first(), 'leisure'); await sleep(1300); await S.shot('n2');
    await tap(f().locator('xpath=//*[contains(text(),"Eating out")]').first(), 'eating out'); await sleep(1300); await S.shot('n2a');
  });

  await scene('n3', 'Your own labels', 'Tag a payment: holiday, christmas, work.', async () => {
    await go('transactions'); await sleep(900);
    await tap(t('Webwinkel Kado'), 'open payment'); await sleep(1200);
    const box = f().getByPlaceholder('Add a tag, e.g. holiday');
    await scrollTo(box, 'center'); await sleep(500);
    await type(box, 'christmas', 'tag', 80); await S.shot('n3');
    await tap(f().getByRole('button', { name: 'Add', exact: true }).first(), 'add tag'); await sleep(1200); await S.shot('n3a');
  });

  await scene('m03', 'Receipt and parts', 'Keep the receipt. Divide one payment over categories.', async () => {
    await scrollTo(f().getByRole('heading', { name: 'Receipt' }), 'start'); await sleep(2600); await S.shot('m03');
    await scrollTo(f().getByRole('heading', { name: 'Divide over categories' }), 'start'); await sleep(500);
    await tap(t('Divide this payment'), 'divide'); await sleep(600);
    const line = f().locator('.part-line').first(); const cs = line.locator('select');
    const opt = (await cs.locator('option').allInnerTexts()).find((x) => /Gifts|Electronics/.test(x));
    if (opt) await pick(cs, { label: opt }, 'part cat'); else S.log.push('no part option');
    await type(line.getByPlaceholder('0.00'), '39.95', 'part amount', 90); await S.shot('m03a');
    await tap(f().locator('.parts-card button.primary'), 'save parts'); await sleep(900); await S.shot('m03b');
  });

  await scene('n4', 'Insight by tag', 'What the trip really cost, across categories.', async () => {
    await go('insights'); await sleep(700);
    await tap(f().getByRole('button', { name: 'This year', exact: true }).first(), 'this year'); await sleep(1500);
    await scrollTo(t('Your tags'), 'center'); await sleep(1300); await S.shot('n4');
    await tap(t('#holiday'), 'holiday tag', { noScroll: true }); await sleep(1200);
    await scrollTo(t('Transactions: #holiday'), 'start'); await sleep(1200); await S.shot('n4a');
  });

  await scene('m04', 'Trips', 'Give a trip its days. See what it cost.', async () => {
    await go('trips/' + trip.id); await sleep(2300); await S.shot('m04'); await scrollBy(430, 2400); await sleep(1500); await scrollBy(330, 2000); await S.shot('m04a');
  });

  await scene('m05', 'Your month and your year', 'What stood out. With a picture to share.', async () => {
    await go('review'); await sleep(2000); await scrollTo(t('What stood out'), 'start'); await sleep(2600); await S.shot('m05');
    await scrollTo(f().getByRole('heading', { name: 'To share' }), 'start'); await sleep(900); await S.shot('m05a');
  });

  await scene('m06', 'What you own and owe', 'Everything on two sides, in one view.', async () => {
    await go('picture'); await sleep(800); await scrollTo(f().getByRole('heading', { name: 'What you own and what you owe' }), 'start'); await sleep(1200); await S.shot('m06'); await scrollBy(260, 1500);
  });

  await scene('n5', 'The long picture', 'In, out and kept, over the years.', async () => {
    await scrollTo(f().getByRole('heading', { name: 'In and out' }), 'start'); await sleep(1800); await S.shot('n5'); await scrollBy(420, 1800); await sleep(900); await S.shot('n5a');
  });

  await scene('c11', 'From a nudge to action', 'One tap takes you there.', async () => {
    await go('home'); await sleep(1700);
    await tap(f().getByText('Adjust your goal', { exact: true }).first(), 'adjust goal'); await sleep(1400);
    if (!(await f().evaluate(() => location.hash)).includes('goals')) { S.log.push('fallback: opened goals directly'); await go('goals'); }
  });

  await scene('c12', 'Goals that get reached', 'What to set aside, and whether you are on track.', async () => {
    await sleep(1800);
    await scrollTo(t('Pay yourself first'), 'start'); await sleep(1300);
    await tap(f().getByRole('button', { name: /^Use €221/ }).first(), 'use'); await sleep(900); await S.fts();
  });

  await scene('c13', 'No surprise from yearly bills', 'A little every month, inside free to spend.', async () => {
    await scrollTo(t('Smooth your yearly bills'), 'start'); await sleep(1500);
    await tap(sw('Smooth your yearly bills'), 'smooth', { noScroll: true }); await sleep(1100); await S.fts();
  });

  await scene('m07', 'Challenges', 'A no-spend weekend. A week under your usual.', async () => {
    await scrollTo(f().getByRole('heading', { name: 'Challenges' }), 'start'); await sleep(1800); await S.shot('m07');
    await tap(f().getByRole('button', { name: 'Start', exact: true }).first(), 'start challenge'); await sleep(1200); await S.shot('m07a');
  });

  await scene('c14', 'A bill that does not fit', 'Only the missing amount comes from savings.', async () => {
    await go('preferences'); await scrollTo(t("Cover bills that don't fit"), 'start'); await sleep(1200);
    const acc = f().locator('select').filter({ has: f().locator('option', { hasText: 'Savings account ·' }) }).first();
    await scrollTo(acc, 'center'); await pick(acc, { index: 2 }, 'cover account'); await S.shot('c14a');
    await tap(sw('Cover bills automatically'), 'coverswitch', { noScroll: true }); await sleep(1200);
  });

  await scene('c15', 'And it is your bank too', 'Every payment checked against what you can spend.', async () => {
    await go('pay'); await sleep(400);
    await tap(f().getByRole('radio', { name: /Someone new/ }).first(), 'somenew', { after: 350 });
    await tap(t('Make up an example IBAN'), 'iban', { after: 350 });
    await type(f().locator('input[placeholder="0,00"]').first(), '45', 'amount', 90);
    await tap(f().getByRole('button', { name: 'Check', exact: true }).last(), 'check'); await sleep(900); await scrollTo(f().getByRole('button', { name: /^Send €/ }).first(), 'center', -170); await S.shot('c15a');
  });

  await scene('m08', 'Beyond your account', 'An allowance you may be missing. A tax return in time.', async () => {
    await S.fts(false);
    await go('home'); await scrollTo(f().getByRole('heading', { name: 'Money you may be missing' }), 'start'); await sleep(2800); await S.shot('m08'); await scrollBy(300, 2600);
  });

  await scene('m09', 'Just ask', 'Answers from your own figures. They never leave your bank.', async () => {
    await top(); await tap(f().locator('a[href="#ask"]').first(), 'ask icon', { noScroll: true }); await sleep(900);
    const box = f().getByPlaceholder('What did I spend on groceries last month?'); const ask = f().getByRole('button', { name: 'Ask', exact: true });
    await type(box, 'What did I spend on groceries last month?', 'q1', 32); await tap(ask, 'ask 1', { noScroll: true }); await sleep(2300); await S.shot('m09');
    await type(f().locator('form input').first(), 'Can I afford €200?', 'q2', 45); await tap(ask, 'ask 2', { noScroll: true }); await sleep(900);
    await f().evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })); await sleep(900); await S.shot('m09a');
  });

  await S.fts(false);
  await curtain(true, 'pfm.', 'Know what you can spend.', 'See where your money went. See what is coming. Just ask.');
  await scene('c16', '', null, async () => { await sleep(2500); }, 5.5);
  const r = await S.done(); console.log(JSON.stringify(r, null, 1));
})();
