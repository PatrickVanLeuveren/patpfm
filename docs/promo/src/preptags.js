// tags the demo household already gave: a summer trip and some Christmas shopping
module.exports = async (api) => {
  const tag = async (qs, pick, tags) => { const r = await api('/transactions?limit=50&' + qs); const out = []; for (const t of r.items.filter(pick)) { await api('/transactions/' + t.id, { tags }, 'PATCH'); out.push(t.merchant + ' ' + t.amount); } return out; };
  const log = [];
  log.push(...await tag('q=reisbureau&from=2026-01-01', () => true, ['holiday']));
  log.push(...await tag('from=2026-07-14&to=2026-07-20', (t) => /TankPunt|Pizzeria|Parkeer|Koffiehuis/.test(t.merchant), ['holiday']));
  log.push(...await tag('from=2026-11-24&to=2026-12-11', (t) => /Online shopping|Shopping/.test(t.category || ''), ['christmas']));
  return log;
};
