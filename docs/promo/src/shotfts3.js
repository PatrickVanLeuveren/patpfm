const { chromium } = require('playwright');
(async()=>{const b=await chromium.launch();const p=await (await b.newContext({viewport:{width:1280,height:900},deviceScaleFactor:2})).newPage();
await p.goto('http://localhost:3000/');await p.evaluate(async()=>{await fetch('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:'demo'})})});await p.goto('http://localhost:3000/#calculations');await p.reload();await p.waitForTimeout(2000);
await p.locator('xpath=//*[normalize-space(text())="Free to spend"]').first().evaluate(e=>e.click());await p.waitForTimeout(2500);
await p.locator('.react-flow__controls-fitview').click().catch(e=>console.log('nofit'));await p.waitForTimeout(1200);
await p.screenshot({path:__dirname+'/pdf3/calc-fts.png'});
const pane=p.locator('.react-flow').first();await pane.screenshot({path:__dirname+'/pdf3/calc-fts-graph.png'});
console.log(await p.evaluate(()=>[...document.querySelectorAll('.react-flow__node')].map(n=>n.innerText.replace(/\n+/g,' | ').slice(0,90))));
await b.close()})()
