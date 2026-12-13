// Example investment plan of the "Living together, renting" prototype: €250 a month to an index fund
// provider since February 2025, one extra deposit of €1,000 in January 2026, and a value the user
// read in the provider's app on 1 December 2026.
const I = { provider: 'Indexfonds Direct', monthly: 250, day: 2, start: '2025-02-02', extra: [['2026-01-20', 1000]], value: 7420, valueOn: '2026-12-01', today: '2026-12-13',
  savings: 19500, essentialMonth: 2350, income: 5070, spending: 3900 };
const eur = (v, d = 0) => new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: d, minimumFractionDigits: d }).format(v);
const months = (a, b) => { const x = new Date(a), y = new Date(b); return (y.getFullYear() - x.getFullYear()) * 12 + y.getMonth() - x.getMonth(); };
const deposits = months(I.start, I.today) + 1;                         // monthly deposits made, including this month's
const putIn = deposits * I.monthly + I.extra.reduce((s, [, v]) => s + v, 0);
const gain = I.value - putIn;
const bufferMonths = Math.floor(I.savings / I.essentialMonth);
// Value after n months at a yearly return, with a monthly deposit.
const project = (start, monthly, yearPct, n) => { const r = Math.pow(1 + yearPct / 100, 1 / 12) - 1; let v = start; for (let i = 0; i < n; i++) v = v * (1 + r) + monthly; return v; };
