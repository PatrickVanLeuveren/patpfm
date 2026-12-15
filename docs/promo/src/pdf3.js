// Brochure, second version.  node pdf2.js bank | cust | build
const { chromium } = require('playwright'); const fs = require('fs');
const BASE = 'http://localhost:3000';
const mode = process.argv[2];
const DIR = __dirname + '/pdf3';
fs.mkdirSync(DIR, { recursive: true });
(async () => {
  const b = await chromium.launch();
  async function sess(user, pw, vp) { const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2 }); const p = await ctx.newPage(); await p.goto(BASE + '/'); await p.evaluate(async ([n, pw]) => { await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(n ? { name: n, password: pw } : { password: pw }) }); }, [user, pw]); await p.reload(); await p.waitForTimeout(1500); await p.addStyleTag({ content: '::-webkit-scrollbar{display:none}' }); return p; }
  const T = (p, t) => p.getByText(t).first();
  const X = (p, t) => p.locator(`xpath=//*[normalize-space(text())="${t}"]`);
  const click = (l) => l.evaluate((e) => e.click(), null, { timeout: 4000 });
  async function shot(p, key, hash, anchor, off = -70, pre, clip) { try { if (hash !== null) { await p.goto(BASE + '/#' + hash); await p.waitForTimeout(1600); } if (pre) await pre(p); if (anchor) { await anchor.evaluate((el, o) => window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top + o), off, { timeout: 4000 }); } else if (anchor !== false) await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(700); await p.screenshot({ path: `${DIR}/${key}.png`, ...(clip ? { clip } : {}) }); } catch (e) { console.log('FAIL', key, String(e.message).slice(0, 120)); } }
  const PH = { width: 390, height: 800 };
  if (mode === 'cust') {
    let p = await sess('', 'demo', PH);
    // the same preparation as the film: a pattern the app is not sure about, and a second salary for the renting couple
    const api = (path, body) => p.evaluate(async ([path, body]) => { const r = await fetch('/api' + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); return r.json().catch(() => null); }, [path, body]);
    await api('/feeds/transactions', JSON.parse(fs.readFileSync(__dirname + '/prep-demo.json', 'utf8')));
    await api('/login', { name: 'couple-renting', password: 'demo-couple-renting-pw' });
    const ref = (await api('/feeds')).accounts[0].ref; const recs = [];
    for (let m = 7; m <= 11; m++) { const mm = String(m).padStart(2, '0'); recs.push({ transactionId: `zg-${m}`, accountRef: ref, bookingDate: `2026-${mm}-23`, amount: 265000, description: `SALARIS 2026-${mm} ZORGGROEP WEST`, counterpartyName: 'Zorggroep West' }, { transactionId: `zgo-${m}`, accountRef: ref, bookingDate: `2026-${mm}-24`, amount: -265000, description: 'Naar gezamenlijke spaarrekening', counterpartyName: 'Spaarrekening samen' }); }
    await api('/feeds/transactions', { backfill: true, records: recs });
    await api('/feeds/transactions', { records: [{ transactionId: 'zg-live', accountRef: ref, bookingDate: (await api('/me')).today, amount: -450, description: 'BEA Bakkerij Zon' }] });
    await api('/login', { password: 'demo' }); await p.reload(); await p.waitForTimeout(1500);
    const api3 = (path, body, method) => p.evaluate(async ([p, b, m]) => { const r = await fetch('/api' + p, b ? { method: m || 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) } : { method: m || 'GET' }); return r.json().catch(() => null); }, [path, body, method]);
    console.log('tags', (await require('./preptags.js')(api3)).length, 'new', (await require('./prepnew.js')(api3)).length);
    const trip = (await api3('/trips'))[0]; const kado = (await api3('/transactions?limit=5&q=webwinkel&from=2026-12-12')).items[0];
    const H = (p, n) => p.getByRole('heading', { name: n }).first();
    await shot(p, 'home', 'home', T(p, 'How we got there'), -210, async (p) => { await click(p.getByText('List', { exact: true }).first()); await p.waitForTimeout(600); });
    await shot(p, 'fts-list', null, T(p, 'How we got there'), -60);
    await shot(p, 'fts-steps', null, T(p, 'How we got there'), -60, async (p) => { await click(p.getByText('Steps', { exact: true }).first()); await p.waitForTimeout(600); });
    await shot(p, 'fts-day', null, T(p, 'How we got there'), -60, async (p) => { await click(p.getByText('Per day', { exact: true }).first()); await p.waitForTimeout(600); });
    await shot(p, 'finmonth', 'home', T(p, 'Your financial month runs'), -330, async (p) => { await click(p.getByText('Change', { exact: true }).first()); await p.waitForTimeout(600); });
    await shot(p, 'outlook', 'outlook', T(p, 'Projected balance'), -150);
    await shot(p, 'prediction', 'outlook', null, 0, async (p) => { await click(p.getByText('Employer BV · Thu 24 Dec').first()); await p.waitForTimeout(1500); });
    await shot(p, 'notsure', 'recurring', T(p, 'Not sure: is this a pattern?'), -80);
    await shot(p, 'insights', 'insights', T(p, 'Where the money went'), -70);
    await shot(p, 'moments', 'insights', T(p, 'Your month in moments'), -70);
    await shot(p, 'picture', 'picture', null);
    await shot(p, 'nudge', 'home', null);
    await shot(p, 'goalcard', 'goals', X(p, 'Summer trip to Lisbon').last(), -90);
    await shot(p, 'payfirst', 'goals', T(p, 'Pay yourself first'), -70);
    await shot(p, 'smooth', 'goals', T(p, 'Smooth your yearly bills'), -70);
    await shot(p, 'cover', 'preferences', T(p, "Cover bills that don't fit"), -60);
    await shot(p, 'pay', 'pay', false, 0, async (p) => { await click(p.getByRole('radio', { name: /Someone new/ }).first()); await click(p.getByText('Make up an example IBAN').first()); await p.locator('input[placeholder="0,00"]').first().pressSequentially('45', { timeout: 3000 }); await click(p.getByRole('button', { name: 'Check', exact: true }).last()); await p.waitForTimeout(1800); await p.getByText('Free to spend').last().evaluate((el) => el.scrollIntoView({ block: 'center' })).catch(() => {}); });
    await shot(p, 'ask', 'ask', false, 0, async (p) => { const box = p.getByPlaceholder('What did I spend on groceries last month?'); await box.fill('What did I spend on groceries last month?'); await p.getByRole('button', { name: 'Ask', exact: true }).click(); await p.waitForTimeout(1500); await p.locator('form input').first().fill('Can I afford €200?'); await p.getByRole('button', { name: 'Ask', exact: true }).click(); await p.waitForTimeout(1500); await p.evaluate(() => window.scrollTo(0, 60)); });
    await shot(p, 'afford', 'outlook', T(p, 'Can I afford this?'), -70, async (p) => { await p.getByPlaceholder('What is it? e.g. Festival ticket').fill('Festival ticket'); await p.getByPlaceholder('€ amount').fill('180'); await p.getByRole('button', { name: 'Check', exact: true }).first().click(); await p.waitForTimeout(1500); });
    await shot(p, 'term', 'home', T(p, 'How we got there'), -210, async (p) => { await click(p.getByText('List', { exact: true }).first()); await click(p.locator('[data-term="free-to-spend"] .term-ask').first()); await p.waitForTimeout(700); });
    await p.reload(); await p.waitForTimeout(1200);
    await shot(p, 'trip', 'trips/' + trip.id, null);
    await shot(p, 'receipt', 'transactions/' + kado.id, H(p, 'Receipt'), -70);
    await shot(p, 'review', 'review', H(p, 'What stood out'), -70);
    await shot(p, 'review-share', 'review', H(p, 'To share'), -70);
    await shot(p, 'networth', 'picture', H(p, 'What you own and what you owe'), -70);
    await shot(p, 'challenges', 'goals', H(p, 'Challenges'), -70);
    await shot(p, 'allowances', 'home', H(p, 'Money you may be missing'), -70);
    p = await sess('couple-renting', 'demo-couple-renting-pw', PH);
    await shot(p, 'income-nudge', 'home', null);
    await shot(p, 'income-widget', 'home', T(p, 'Before'), -260);
    p = await sess('family-baby', 'demo-family-baby-pw', PH);
    await shot(p, 'waysout', 'home', T(p, 'Lowest point'), -70);
  }
  if (mode === 'bank') {
    let p = await sess('', 'demo', { width: 1280, height: 720 });
    await shot(p, 'calc-new', 'calculations', null, 0, async (p) => { await click(X(p, 'Eating out vs usual').first()); await p.waitForTimeout(2500); });
    await shot(p, 'calc-fts', 'calculations', null, 0, async (p) => { await click(X(p, 'Free to spend').first()); await p.waitForTimeout(2500); });
    await shot(p, 'rule', 'nudges/rules', null, 0, async (p) => { await click(X(p, 'Eating out above usual').first()); await p.waitForTimeout(1800); });
    await shot(p, 'rules', 'nudges/rules', X(p, 'Eating out above usual').first(), -420);
    await shot(p, 'care', 'care', null);
    await shot(p, 'care-groups', 'care', false, 0, async (p) => { await click(p.getByText('Who we do well for', { exact: true }).first()); await p.waitForTimeout(900); await p.evaluate(() => window.scrollBy(0, 260)); });
    await shot(p, 'reporting', 'reporting', null);
    await shot(p, 'feed', 'admin', T(p, 'Data feeds'), -40);
    p = await sess('', 'demo', PH);
    await shot(p, 'phone-nudge', 'home', null);
    await shot(p, 'b-ask', 'ask', false, 0, async (p) => { const box = p.getByPlaceholder('What did I spend on groceries last month?'); await box.fill('What did I spend on eating out this month?'); await p.getByRole('button', { name: 'Ask', exact: true }).click(); await p.waitForTimeout(1500); });
    await shot(p, 'b-allowances', 'home', p.getByRole('heading', { name: 'Money you may be missing' }).first(), -70);
    await shot(p, 'b-challenges', 'goals', p.getByRole('heading', { name: 'Challenges' }).first(), -70);
  }
  if (mode === 'build') {
    const pages = JSON.parse(fs.readFileSync(__dirname + '/' + (process.argv[3] || 'pages2.json'), 'utf8'));
    const img = (k) => 'data:image/png;base64,' + fs.readFileSync(`${DIR}/${k}.png`).toString('base64');
    const logo = fs.existsSync('/home/user/patpfm/apps/web/public/favicon.svg') ? fs.readFileSync('/home/user/patpfm/apps/web/public/favicon.svg', 'utf8') : '';
    let html = `<!doctype html><html><head><meta charset="utf-8"><style>
    @page{size:A4;margin:0} *{box-sizing:border-box} body{margin:0;font-family:Inter,"Helvetica Neue",Arial,sans-serif;color:#1d1437}
    .pg{width:210mm;height:297mm;padding:17mm 16mm 16mm;page-break-after:always;position:relative;overflow:hidden;background:linear-gradient(180deg,#f3edff 0%,#fff 34%);display:flex;flex-direction:column}
    .cover{background:radial-gradient(160mm 120mm at 20% 10%,#6d3fe0 0%,#2a1560 50%,#140a30 100%);color:#fff;align-items:center;text-align:center;padding-top:20mm}
    .cover .brand{font-size:30pt;font-weight:800;display:flex;align-items:center;gap:4mm}.cover .brand svg{width:16mm;height:16mm}
    .cover h1{font-size:42pt;line-height:1.06;margin:8mm 0 4mm;letter-spacing:-.02em}.cover p{font-size:15pt;line-height:1.4;max-width:150mm;margin:0;color:#e3d9ff}
    .cover .ph{margin-top:10mm;width:92mm;border-color:#0c0718}
    .kick{font-size:10pt;letter-spacing:.16em;text-transform:uppercase;color:#6d3fe0;font-weight:700}
    h2{font-size:27pt;line-height:1.1;margin:2.5mm 0 4mm;letter-spacing:-.015em}
    p.lead{font-size:12pt;line-height:1.48;margin:0;color:#3a2f5c}
    .row{display:flex;gap:5mm;justify-content:center;align-items:flex-start;margin-top:8mm;flex:1;min-height:0}
    .fig{display:flex;flex-direction:column;align-items:center;min-height:0}
    .ph{border-radius:7mm;border:1.5mm solid #150c2e;overflow:hidden;box-shadow:0 5mm 12mm rgba(60,30,140,.22);background:#fff}.ph img{display:block;width:100%}
    .row.n3 .ph{width:56.5mm}.row.n2 .ph{width:72mm}.row.n1 .ph{width:80mm}
    .cap{font-size:9.6pt;line-height:1.35;color:#3a2f5c;margin-top:3.5mm;text-align:center;max-width:58mm}.cap b{color:#1d1437;display:block;font-size:10.2pt;margin-bottom:.6mm}
    .row.n2 .cap{max-width:72mm}
    .wide{flex:none;margin-top:7mm;border-radius:3mm;border:1mm solid #150c2e;overflow:hidden;box-shadow:0 5mm 12mm rgba(60,30,140,.2)}.wide img{display:block;width:100%}
    .wcap{font-size:9.6pt;line-height:1.35;color:#3a2f5c;margin-top:2.5mm}.wcap b{color:#1d1437}
    .duo{display:flex;gap:6mm;margin-top:6mm;align-items:flex-start}.duo .wide{margin-top:0;flex:1}.duo .ph{width:46mm;flex:none}
    ol.q{margin:9mm 0 0;padding:0;list-style:none;counter-reset:q;display:grid;grid-template-columns:1fr 1fr;gap:5mm}
    ol.q li{counter-increment:q;background:#fff;border:.4mm solid #e2d8ff;border-radius:4mm;padding:5.5mm 6mm 5.5mm 18mm;font-size:13pt;font-weight:600;position:relative;box-shadow:0 2mm 6mm rgba(60,30,140,.08)}
    ol.q li:before{content:counter(q);position:absolute;left:5mm;top:4.2mm;width:9mm;height:9mm;border-radius:50%;background:#6d3fe0;color:#fff;font-size:11pt;display:flex;align-items:center;justify-content:center}
    ol.q li small{display:block;font-weight:400;font-size:9.6pt;color:#5a4f80;margin-top:1mm}
    ol.q.tight{gap:3.2mm;margin-top:6mm} ol.q.tight li{padding:3.4mm 5mm 3.4mm 17mm;font-size:12pt} ol.q.tight li:before{top:2.6mm}
    .steps{display:grid;grid-template-columns:repeat(4,1fr);gap:4mm;margin-top:8mm}.steps div{background:#fff;border:.4mm solid #e2d8ff;border-radius:4mm;padding:4.5mm;font-size:9.8pt;line-height:1.4;color:#3a2f5c}.steps b{display:block;color:#6d3fe0;font-size:11pt;margin-bottom:1mm}
    .status{margin-top:6mm;padding:4.5mm 6mm;border-radius:3mm;background:#f1ebff;border-left:1.5mm solid #6d3fe0;font-size:10.2pt;line-height:1.45;color:#3a2f5c}
    .contact{margin-top:5mm;padding:5mm 6mm;border-radius:3mm;background:#2a1560;color:#fff;font-size:11.5pt;line-height:1.5}.contact b{font-size:13pt}
    .cover .cw{margin-top:12mm;width:176mm;border-color:#0c0718}
    .parts{flex:1}.parts table{width:100%;border-collapse:collapse;font-size:10.6pt}.parts td{padding:1.35mm 2mm;border-bottom:.3mm solid #e2d8ff}.parts td.sg{width:7mm;font-weight:700;color:#6d3fe0;text-align:center}.parts td.am{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.parts td small{display:block;color:#5a4f80;font-size:8.8pt;margin-top:.4mm}
    .parts tr.tot td{font-weight:700;border-bottom:0;border-top:.5mm solid #6d3fe0;font-size:11.6pt}.parts p{font-size:9.6pt;line-height:1.4;color:#3a2f5c;margin:3mm 0 0}
    .foot{position:absolute;left:16mm;right:16mm;bottom:8mm;display:flex;justify-content:space-between;font-size:8.5pt;color:#8a7fb0}
    </style></head><body>`;
    const cap = (c) => (c ? `<div class="cap"><b>${c[0]}</b>${c[1]}</div>` : '');
    pages.forEach((pg, i) => {
      if (pg.k === 'cover') { html += `<section class="pg cover"><div class="brand">${logo}pfm.</div><h1>${pg.h}</h1><p>${pg.p}</p>${pg.img ? `<div class="ph"><img src="${img(pg.img[0])}"></div>` : `<div class="wide cw"><img src="${img(pg.wideimg)}"></div>`}</section>`; return; }
      html += `<section class="pg"><div class="kick">${pg.kick}</div><h2>${pg.h}</h2><p class="lead">${pg.p}</p>`;
      if (pg.list) html += `<ol class="q ${pg.list.length > 8 ? 'tight' : ''}">${pg.list.map((x) => `<li>${x[0]}<small>${x[1]}</small></li>`).join('')}</ol>`;
      if (pg.steps) html += `<div class="steps">${pg.steps.map((x) => `<div><b>${x[0]}</b>${x[1]}</div>`).join('')}</div>`;
      if (pg.wide) html += pg.wide.map((w) => `<div class="wide"><img src="${img(w[0])}" style="${w[3] ? `height:${w[3]}mm;object-fit:cover;object-position:${w[4] || 'top'}` : ''}"></div><div class="wcap"><b>${w[1]}</b> ${w[2]}</div>`).join('');
      if (pg.parts) html += `<div class="duo"><div class="parts"><table>${pg.parts.rows.map((r) => `<tr class="${r[3] || ''}"><td class="sg">${r[0]}</td><td>${r[1]}</td><td class="am">${r[2]}</td></tr>`).join('')}</table><p>${pg.parts.note}</p></div><div class="fig"><div class="ph"><img src="${img(pg.parts.phone[0])}" style="height:70mm;object-fit:cover;object-position:top"></div>${cap(pg.parts.phone.slice(1))}</div></div>`;
      if (pg.duo) html += `<div class="duo"><div><div class="wide"><img src="${img(pg.duo[0][0])}"></div><div class="wcap"><b>${pg.duo[0][1]}</b> ${pg.duo[0][2]}</div></div><div class="fig"><div class="ph"><img src="${img(pg.duo[1][0])}"></div>${cap(pg.duo[1].slice(1))}</div></div>`;
      if (pg.img) html += `<div class="row n${pg.img.length}">${pg.img.map((k, j) => `<div class="fig"><div class="ph"><img src="${img(k)}"></div>${cap(pg.caps && pg.caps[j])}</div>`).join('')}</div>`;
      if (pg.status) html += `<div class="status">${pg.status}</div>`;
      if (pg.contact) html += `<div class="contact">${pg.contact}</div>`;
      html += `<div class="foot"><span>${pages[0].foot || 'pfm. Know what you can spend.'}</span><span>${i + 1}</span></div></section>`;
    });
    html += '</body></html>';
    fs.writeFileSync(DIR + '/brochure.html', html);
    const d = await (await b.newContext()).newPage(); await d.goto('file://' + DIR + '/brochure.html'); await d.waitForTimeout(1200);
    await d.pdf({ path: __dirname + '/' + (process.argv[4] || 'PFM-brochure-v2.pdf'), format: 'A4', printBackground: true });
    console.log('pdf done');
  }
  await b.close();
})();
