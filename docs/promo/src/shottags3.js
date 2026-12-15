const { chromium } = require('playwright');
(async()=>{const b=await chromium.launch();const p=await (await b.newContext({viewport:{width:390,height:800},deviceScaleFactor:2})).newPage();
await p.goto('http://localhost:3000/');
const api=(path)=>p.evaluate(async(path)=>(await fetch('/api'+path)).json(),path);
await p.evaluate(async()=>{await fetch('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:'demo'})})});
await p.reload();await p.waitForTimeout(1500);await p.addStyleTag({content:'::-webkit-scrollbar{display:none}'});
const at=async(loc,off)=>{await loc.evaluate((el,o)=>window.scrollTo(0,window.scrollY+el.getBoundingClientRect().top+o),off);await p.waitForTimeout(600)};
const kado=(await api('/transactions?limit=5&q=webwinkel&from=2026-12-12')).items[0];
await p.goto('http://localhost:3000/#transactions/'+kado.id);await p.waitForTimeout(1800);
await at(p.getByText('Category',{exact:true}).first(),-90);await p.screenshot({path:'pdf3/tag-edit.png'});
await p.goto('http://localhost:3000/#transactions?tag=holiday');await p.waitForTimeout(1800);await p.evaluate(()=>window.scrollTo(0,0));await p.waitForTimeout(500);await p.screenshot({path:'pdf3/tag-search.png'});
await p.goto('http://localhost:3000/#insights');await p.waitForTimeout(2000);
await p.getByRole('button',{name:'This year',exact:true}).click();await p.waitForTimeout(1800);
await p.getByText('#holiday').first().evaluate(e=>e.click());await p.waitForTimeout(1200);
await at(p.getByText('Your tags').first(),-80);await p.screenshot({path:'pdf3/tag-insight.png'});
await b.close()})()
