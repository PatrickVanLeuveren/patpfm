// extra preparation for the third version: a trip, a receipt photo
const { chromium } = require('playwright'); const fs = require('fs');
module.exports = async (api) => {
  const log = [];
  if (!fs.existsSync(__dirname + '/receipt.jpg')) {
    const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 380, height: 520 } });
    await p.setContent(`<body style="margin:0;background:#cfc7ba;display:grid;place-items:center;height:100vh"><div style="width:310px;background:#fdfcf8;padding:22px 20px;font:15px/1.7 'Courier New',monospace;color:#222;transform:rotate(-2deg);box-shadow:0 8px 24px #0005"><div style="text-align:center;font-weight:bold;font-size:16px">WEBWINKEL KADO</div><div style="text-align:center">Thank you for your order</div><hr style="border:0;border-top:1px dashed #888"><div style="display:flex;justify-content:space-between"><span>Wireless headphones</span><span>39,95</span></div><div style="display:flex;justify-content:space-between"><span>Gift wrap</span><span>3,50</span></div><div style="display:flex;justify-content:space-between"><span>Scented candle</span><span>8,78</span></div><div style="display:flex;justify-content:space-between"><span>Board game</span><span>__REST__</span></div><hr style="border:0;border-top:1px dashed #888"><div style="display:flex;justify-content:space-between;font-weight:bold"><span>TOTAL</span><span>__TOTAL__</span></div><div style="margin-top:10px">Paid by card · 12-12-2026</div><div>Return within 30 days with this receipt</div></div></body>`.replace('__REST__', '11,95').replace('__TOTAL__', '€ 64,18'));
    await p.screenshot({ path: __dirname + '/receipt.jpg', type: 'jpeg', quality: 70 }); await b.close();
  }
  const kado = (await api('/transactions?limit=5&q=webwinkel&from=2026-12-12')).items[0];
  log.push('kado ' + JSON.stringify(kado).slice(0, 200));
  const img = 'data:image/jpeg;base64,' + fs.readFileSync(__dirname + '/receipt.jpg').toString('base64');
  log.push('receipt ' + JSON.stringify(await api('/transactions/' + kado.id + '/receipt', { image: img }, 'PUT')).slice(0, 60));
  log.push('trip ' + JSON.stringify(await api('/trips', { name: 'Holiday', startsOn: '2026-07-14', endsOn: '2026-07-20' })).slice(0, 200));
  return log;
};
