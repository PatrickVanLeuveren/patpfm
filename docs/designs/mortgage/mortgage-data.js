// Example mortgage of the "Married, a baby, own house" prototype: matches its monthly debit of €1,568.
const M = { lender: 'Hypotheekbank Nederland', number: '4471200', original: 430000, start: '2022-03-01', years: 30, rate: 0.019, fixedUntil: '2027-03-01', home: 465000, today: '2026-12-13', marketRate: 0.038 };
const eur = (v, d = 0) => new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: d, minimumFractionDigits: d }).format(v);
const annuity = (P, rate, n) => { const r = rate / 12; return r ? P * r / (1 - Math.pow(1 + r, -n)) : P / n; };
const monthsBetween = (a, b) => { const x = new Date(a), y = new Date(b); return (y.getFullYear() - x.getFullYear()) * 12 + y.getMonth() - x.getMonth(); };
const payment = annuity(M.original, M.rate, M.years * 12);
const paid = monthsBetween(M.start, M.today) + 1; // payments made, including this month's
function balanceAfter(P, rate, pmt, k) { const r = rate / 12; return P * Math.pow(1 + r, k) - pmt * (Math.pow(1 + r, k) - 1) / r; }
const debt = balanceAfter(M.original, M.rate, payment, paid);
const interestNow = debt * M.rate / 12;
const leftMonths = M.years * 12 - paid;
const toFixedEnd = monthsBetween(M.today, M.fixedUntil);
const debtAtReset = balanceAfter(debt, M.rate, payment, toFixedEnd);
const newPayment = (rate, extra = 0) => annuity(Math.max(0, debtAtReset - extra), rate, leftMonths - toFixedEnd);
