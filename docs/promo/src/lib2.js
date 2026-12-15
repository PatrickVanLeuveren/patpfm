// Stage for the second version: a device (phone or desktop) with the app in an iframe, captions, a free-to-spend
// badge, a pointer, zoom, and scenes whose length follows the voice-over clip of the same id.
const { chromium } = require('playwright');
const fs = require('fs');
const { execSync } = require('child_process');
const BASE = 'http://localhost:3000';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GEO = {
  phone: { left: 150, top: 30, w: 390, h: 690, s: 1.44, r: 44 },
  desk: { left: 140, top: 28, w: 1280, h: 687, s: 1.28, r: 12 },
};
function stageHtml(kind) {
  const phone = kind === 'phone';
  const g = GEO[kind];
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{margin:0;height:100%;overflow:hidden;font-family:Inter,"Plus Jakarta Sans","Helvetica Neue",Arial,sans-serif;color:#fff}
  body{background:radial-gradient(1200px 800px at 15% 10%,#6d3fe0 0%,#2a1560 45%,#140a30 100%)}
  #port{position:absolute;left:${g.left}px;top:${g.top}px;width:${g.w * g.s}px;height:${g.h * g.s}px;border-radius:${g.r * (phone ? g.s : 1)}px;overflow:hidden;background:#fff;box-shadow:0 0 0 ${phone ? 12 : 6}px #0c0718,0 40px 90px rgba(0,0,0,.55);transition:opacity .5s,filter .5s}
  #dev{position:absolute;left:0;top:0;width:${g.w}px;height:${g.h}px;transform-origin:top left;transform:scale(${g.s});transition:transform .8s cubic-bezier(.4,0,.2,1)}
  iframe{border:0;width:100%;height:100%;display:block}
  #port2{position:absolute;left:1330px;top:60px;width:${390 * 1.3}px;height:${690 * 1.3}px;border-radius:${44 * 1.3}px;overflow:hidden;background:#fff;box-shadow:0 0 0 12px #0c0718,0 40px 90px rgba(0,0,0,.6);transform:translateX(760px);transition:transform .8s cubic-bezier(.4,0,.2,1);z-index:3}
  #dev2{position:absolute;left:0;top:0;width:390px;height:690px;transform-origin:top left;transform:scale(1.3)}
  #txt{position:absolute;${phone ? 'left:810px;top:0;width:1010px;height:1080px;display:flex;flex-direction:column;justify-content:center' : 'left:140px;top:928px;width:1640px;height:140px;display:flex;flex-direction:column;justify-content:center'}}
  #kicker{font-size:${phone ? 26 : 20}px;letter-spacing:.16em;text-transform:uppercase;color:#c9b6ff;font-weight:700;margin-bottom:${phone ? 22 : 6}px;transition:opacity .35s}
  #cap{font-size:${phone ? 64 : 34}px;line-height:1.2;font-weight:650;transition:opacity .35s}
  #fts{position:absolute;${phone ? 'left:810px;top:70px' : 'right:150px;top:944px'};padding:${phone ? '20px 30px' : '10px 22px'};border-radius:22px;background:rgba(255,255,255,.1);border:2px solid rgba(201,182,255,.45);opacity:0;transition:opacity .5s,background .6s,transform .4s}
  #fts .l{font-size:${phone ? 20 : 15}px;letter-spacing:.16em;text-transform:uppercase;color:#c9b6ff;font-weight:700}
  #fts .v{font-size:${phone ? 60 : 34}px;font-weight:800;letter-spacing:-.01em;margin-top:2px}
  #fts .d{font-size:${phone ? 24 : 16}px;opacity:.85}
  #fts .chg{display:inline-block;margin-left:16px;font-size:${phone ? 30 : 20}px;font-weight:700;padding:2px 14px;border-radius:999px;opacity:0;transition:opacity .4s}
  #fts.flash{background:rgba(183,155,255,.4);transform:scale(1.04)}
  #brand{position:absolute;right:60px;top:44px;font-size:30px;font-weight:800;letter-spacing:.02em;opacity:.9}
  #curtain{position:absolute;inset:0;background:radial-gradient(1000px 700px at 50% 40%,#4a26a8 0%,#1a0d3d 60%,#0d0620 100%);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;transition:opacity .7s;z-index:10;pointer-events:none}
  #curtain .big{font-size:120px;font-weight:800;letter-spacing:-.02em;transition:opacity .4s}
  #curtain .sub{font-size:46px;font-weight:600;margin-top:26px;max-width:1400px;line-height:1.3;transition:opacity .4s}
  #curtain .lbl{font-size:28px;letter-spacing:.16em;text-transform:uppercase;color:#c9b6ff;font-weight:700;margin-bottom:18px;transition:opacity .4s}
  #tap{position:absolute;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;background:rgba(255,255,255,.35);border:3px solid #fff;box-shadow:0 0 0 3px rgba(80,40,180,.7);opacity:0;z-index:6;pointer-events:none}
  #tap.on{animation:tp .7s ease-out}
  @keyframes tp{0%{opacity:0;transform:scale(1.6)}35%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(.6)}}
  #cur{position:absolute;left:900px;top:600px;width:30px;height:30px;z-index:7;pointer-events:none;opacity:0;filter:drop-shadow(0 2px 3px rgba(0,0,0,.5))}
  #hl{position:absolute;border:4px solid #ffb020;border-radius:14px;box-shadow:0 0 0 6px rgba(255,176,32,.25);opacity:0;transition:opacity .35s;z-index:4;pointer-events:none}
  </style></head><body>
  <div id="brand">pfm.</div>
  <div id="port"><div id="dev"><iframe name="app" src="/"></iframe></div></div>
  ${phone ? '' : '<div id="port2"><div id="dev2"><iframe name="app2" src="about:blank"></iframe></div></div>'}
  <div id="txt"><div id="kicker"></div><div id="cap"></div></div>
  <div id="fts"><div class="l">Free to spend</div><div class="v"><span class="n"></span><span class="chg"></span></div><div class="d"></div></div>
  <div id="hl"></div><div id="tap"></div>
  <svg id="cur" viewBox="0 0 24 24"><path d="M4 2l15 9-6.5 1.5L16 20l-3 1.5-3.5-7.5L5 18z" fill="#fff" stroke="#14092e" stroke-width="1.4" stroke-linejoin="round"/></svg>
  <div id="curtain"><div class="lbl"></div><div class="big"></div><div class="sub"></div></div>
  </body></html>`;
}
const eur = (c) => (c < 0 ? '−' : '') + '€' + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function voDurations(dir) {
  const d = {};
  if (!fs.existsSync(dir)) return d;
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.mp3')) d[f.replace('.mp3', '')] = parseFloat(execSync(`ffprobe -v error -show_entries format=duration -of csv=p=0 "${dir}/${f}"`).toString());
  return d;
}

async function make(kind, outDir, opts = {}) {
  const g = GEO[kind];
  const vo = voDurations(opts.vo || __dirname + '/vo');
  const browser = await chromium.launch();
  const pre = await browser.newContext();
  const pp = await pre.newPage();
  await pp.goto(BASE + '/');
  await pp.evaluate(async () => { await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'demo' }) }); });
  const state = await pre.storageState();
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, storageState: state, recordVideo: { dir: outDir, size: { width: 1920, height: 1080 } } });
  const born = Date.now();
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept().catch(() => {}));
  await page.route(BASE + '/__stage', (r) => r.fulfill({ contentType: 'text/html', body: stageHtml(kind) }));
  await page.goto(BASE + '/__stage');
  await page.waitForTimeout(2500);
  const S = { page, ctx, browser, kind, t0: 0, born, log: [], marks: [], vo, cur: { x: 900, y: 600 }, zoomed: false };
  S.frameName = 'app';
  S.f = () => page.frame({ name: S.frameName });
  S.css = async () => { await S.f().addStyleTag({ content: '::-webkit-scrollbar{display:none} html{scrollbar-width:none}' }).catch(() => {}); };
  await S.css();
  S.api = (path, body, method) => S.f().evaluate(async ([p, b, m]) => { const r = await fetch('/api' + p, b ? { method: m || 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) } : { method: m || 'GET' }); return r.json().catch(() => null); }, [path, body, method]);
  S.start = () => { S.t0 = Date.now(); S.offset = (S.t0 - born) / 1000; };
  S.now = () => (Date.now() - S.t0) / 1000;
  S.say = async (kicker, text) => { await page.evaluate(async ([k, t]) => { const c = document.getElementById('cap'), kk = document.getElementById('kicker'); if (c.textContent === t && kk.textContent === k) return; c.style.opacity = 0; kk.style.opacity = 0; await new Promise((r) => setTimeout(r, 300)); c.textContent = t; kk.textContent = k; c.style.opacity = 1; kk.style.opacity = 1; }, [kicker, text]); };
  S.curtain = async (on, lbl = '', big = '', sub = '') => { await page.evaluate(([on, lbl, big, sub]) => { const c = document.getElementById('curtain'); if (on) { c.querySelector('.lbl').textContent = lbl; c.querySelector('.big').textContent = big; c.querySelector('.sub').textContent = sub; } c.style.opacity = on ? 1 : 0; }, [on, lbl, big, sub]); await sleep(700); };
  S.curtainPart = async (cls, text) => { await page.evaluate(async ([cls, text]) => { const e = document.querySelector('#curtain .' + cls); e.style.opacity = 0; await new Promise((r) => setTimeout(r, 380)); e.textContent = text; e.style.opacity = 1; }, [cls, text]); };
  S.go = async (hash) => { await S.f().evaluate((h) => { location.hash = h; window.scrollTo(0, 0); }, hash); await sleep(1100); await S.css(); };
  S.scrollTo = async (loc, block = 'center', off = 0) => { try { await loc.evaluate((el, [b, off]) => { const r = el.getBoundingClientRect(); const y = window.scrollY + (b === 'start' ? r.top - 70 : r.top + r.height / 2 - innerHeight / 2) + off; window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' }); }, [block, off], { timeout: 4000 }); await sleep(900); } catch (e) { S.log.push('scrollTo failed: ' + String(e.message).slice(0, 90)); } };
  S.scrollBy = async (px, ms = 1200) => { await S.f().evaluate(([px, ms]) => new Promise((res) => { const s = window.scrollY, t = performance.now(); const step = (n) => { const k = Math.min(1, (n - t) / ms); const e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; window.scrollTo(0, s + px * e); k < 1 ? requestAnimationFrame(step) : res(); }; requestAnimationFrame(step); }), [px, ms]); };
  S.top = async () => { await S.f().evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' })); await sleep(800); };
  // where an element of the app is on the stage
  S.frameBox = async () => page.evaluate((n) => { const r = document.querySelector(`iframe[name="${n}"]`).getBoundingClientRect(); return { x: r.x, y: r.y, k: r.width / document.querySelector(`iframe[name="${n}"]`).offsetWidth }; }, S.frameName);
  S.inner = (loc) => loc.evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, null, { timeout: 4000 });
  S.at = async (loc, fx = 0.5, fy = 0.5) => { const [fb, r] = [await S.frameBox(), await S.inner(loc)]; return { x: fb.x + (r.x + r.w * fx) * fb.k, y: fb.y + (r.y + r.h * fy) * fb.k, box: { x: fb.x + r.x * fb.k, y: fb.y + r.y * fb.k, w: r.w * fb.k, h: r.h * fb.k } }; };
  S.ring = async (x, y) => { await page.evaluate(([x, y]) => { const t = document.getElementById('tap'); t.style.left = x + 'px'; t.style.top = y + 'px'; t.classList.remove('on'); void t.offsetWidth; t.classList.add('on'); }, [x, y]); };
  S.pointer = async (on) => { await page.evaluate((on) => { document.getElementById('cur').style.opacity = on ? 1 : 0; }, on); };
  S.glide = async (x, y, ms = 550) => { const from = S.cur; const n = Math.max(4, Math.round(ms / 30)); await page.evaluate(([x, y, ms]) => { const c = document.getElementById('cur'); c.style.transition = `left ${ms}ms cubic-bezier(.4,0,.2,1), top ${ms}ms cubic-bezier(.4,0,.2,1)`; c.style.left = x - 4 + 'px'; c.style.top = y - 2 + 'px'; }, [x, y, ms]); for (let i = 1; i <= n; i++) { const k = i / n; const e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; await page.mouse.move(from.x + (x - from.x) * e, from.y + (y - from.y) * e); await sleep(ms / n); } S.cur = { x, y }; };
  // tap (phone) or click (desktop): shows where, then clicks the element itself
  S.tap = async (loc, name = '', o = {}) => { try { if (!o.noScroll) { await loc.evaluate((el) => { const r = el.getBoundingClientRect(); if (r.top < 90 || r.bottom > innerHeight - 110) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, null, { timeout: 4000 }); await sleep(480); } const p = await S.at(loc); if (kind === 'desk' && S.frameName === 'app') { await S.glide(p.x, p.y, o.ms || 400); await sleep(80); } await S.ring(p.x, p.y); await sleep(230); if (o.real) await page.mouse.click(p.x, p.y); else await loc.evaluate((el) => el.click(), null, { timeout: 4000 }); await sleep(o.after ?? 450); return true; } catch (e) { S.log.push(`tap failed ${name}: ` + String(e.message).slice(0, 110)); return false; } };
  S.drag = async (a, z, ms = 900) => { await S.glide(a.x, a.y, 500); await sleep(150); await page.mouse.down(); await S.glide((a.x + z.x) / 2, (a.y + z.y) / 2 + 12, ms / 2); await S.glide(z.x, z.y, ms / 2); await sleep(150); await page.mouse.up(); await sleep(450); };
  S.type = async (loc, text, name = '', delay = 55) => { try { const p = await S.at(loc); if (kind === 'desk' && S.frameName === 'app') await S.glide(p.x, p.y, 420); await S.ring(p.x, p.y); await loc.evaluate((el) => el.focus(), null, { timeout: 3000 }); await loc.pressSequentially(text, { delay, timeout: 3000 + text.length * (delay + 40) }); await sleep(250); return true; } catch (e) { S.log.push(`type failed ${name}: ` + String(e.message).slice(0, 110)); return false; } };
  S.pick = async (loc, option, name = '') => { try { const p = await S.at(loc); if (kind === 'desk' && S.frameName === 'app') await S.glide(p.x, p.y, 380); await S.ring(p.x, p.y); await sleep(260); await loc.selectOption(option, { timeout: 3000 }); await sleep(500); return true; } catch (e) { S.log.push(`pick failed ${name}: ` + String(e.message).slice(0, 110)); return false; } };
  S.t = (text, exact = false) => S.f().getByText(text, { exact }).first();
  // zoom the device in on an element (or back out with null)
  S.zoom = async (loc, factor = 1.5, fy = 0.5) => { let tr = `scale(${g.s})`; if (loc) { try { const r = await S.inner(loc); const s2 = g.s * factor; const W = g.w * g.s, H = g.h * g.s; let tx = W / 2 - (r.x + r.w / 2) * s2, ty = H * fy - (r.y + r.h / 2) * s2; tx = Math.min(0, Math.max(W - g.w * s2, tx)); ty = Math.min(0, Math.max(H - g.h * s2, ty)); tr = `translate(${tx}px,${ty}px) scale(${s2})`; } catch (e) { S.log.push('zoom failed ' + String(e.message).slice(0, 80)); } } await page.evaluate((tr) => { document.getElementById('dev').style.transform = tr; }, tr); S.zoomed = !!loc; await sleep(830); };
  S.hl = async (loc, pad = 8) => { try { if (!loc) { await page.evaluate(() => { document.getElementById('hl').style.opacity = 0; }); return; } const p = await S.at(loc); await page.evaluate(([b, pad]) => { const h = document.getElementById('hl'); h.style.left = b.x - pad + 'px'; h.style.top = b.y - pad + 'px'; h.style.width = b.w + pad * 2 - 8 + 'px'; h.style.height = b.h + pad * 2 - 8 + 'px'; h.style.opacity = 1; }, [p.box, pad]); } catch (e) { S.log.push('hl failed ' + String(e.message).slice(0, 80)); } };
  // the free-to-spend badge follows the app
  S.ftsLast = null;
  S.fts = async (show = true) => { if (!show) { await page.evaluate(() => { document.getElementById('fts').style.opacity = 0; }); return; } const h = await S.api('/home').catch(() => null); const a = h?.freeToSpend?.amount; if (a == null) return; const d = S.ftsLast == null ? 0 : a - S.ftsLast; await page.evaluate(([v, per, days, d, ds]) => { const b = document.getElementById('fts'); b.querySelector('.n').textContent = v; b.querySelector('.d').textContent = `${per} a day · ${days} days to payday`; b.style.opacity = 1; const c = b.querySelector('.chg'); if (d) { c.textContent = ds; c.style.background = d < 0 ? 'rgba(255,120,140,.35)' : 'rgba(110,230,160,.35)'; c.style.opacity = 1; b.classList.add('flash'); setTimeout(() => b.classList.remove('flash'), 900); setTimeout(() => { c.style.opacity = 0; }, 4200); } }, [eur(a), eur(h.freeToSpend.perDay), h.freeToSpend.daysLeft, d, (d > 0 ? '+' : '−') + eur(Math.abs(d)).replace('−', '')]); S.ftsLast = a; return h; };
  S.user = async (name, pw) => { await page.evaluate(() => { document.getElementById('port').style.opacity = 0; }); await sleep(450); await S.f().evaluate(async ([n, pw]) => { await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(n ? { name: n, password: pw } : { password: pw }) }); location.hash = 'home'; location.reload(); }, [name, pw]).catch(() => {}); await sleep(1900); await S.css(); await page.evaluate(() => { document.getElementById('port').style.opacity = 1; }); await sleep(450); };
  // the second device of the desktop stage: the customer's phone
  S.phone = async (on, hash = 'home') => { if (on) { await page.evaluate((h) => { document.querySelector('iframe[name="app2"]').src = '/#' + h; }, hash); await sleep(1800); S.frameName = 'app2'; await S.css(); } else S.frameName = 'app'; await page.evaluate((on) => { document.getElementById('port2').style.transform = on ? 'translateX(0)' : 'translateX(760px)'; document.getElementById('port').style.filter = on ? 'brightness(.45)' : 'none'; }, on); await sleep(900); };
  // a scene lasts at least as long as its voice-over clip
  S.scene = async (id, kicker, cap, fn, min = 0) => { const st = Date.now(); S.marks.push({ id, t: +((st - S.t0) / 1000).toFixed(2) }); if (cap != null) await S.say(kicker, cap); try { await fn(); } catch (e) { S.log.push(`scene ${id}: ` + String(e.message).slice(0, 160)); } const need = Math.max(min, (vo[id] ?? 0) + 1.0) * 1000; const left = st + need - Date.now(); S.marks[S.marks.length - 1].acted = +((Date.now() - st) / 1000).toFixed(1); S.marks[S.marks.length - 1].need = +(need / 1000).toFixed(1); if (process.env.SHOTS) { fs.mkdirSync(outDir + '-shots', { recursive: true }); await page.screenshot({ path: `${outDir}-shots/${id}.jpg`, type: 'jpeg', quality: 55 }).catch(() => {}); } if (process.env.FAST) return; if (left > 0) await sleep(left); };
  S.shot = async (name) => { if (process.env.SHOTS) { fs.mkdirSync(outDir + '-shots', { recursive: true }); await page.screenshot({ path: `${outDir}-shots/${name}.jpg`, type: 'jpeg', quality: 55 }).catch(() => {}); } };
  S.done = async () => { const total = S.now(); const v = page.video(); await ctx.close(); const path = await v.path(); await browser.close(); const r = { path, offset: S.offset, total, marks: S.marks, log: S.log }; fs.writeFileSync(outDir + '.json', JSON.stringify(r, null, 1)); return r; };
  return S;
}
module.exports = { make, sleep, BASE, eur };
