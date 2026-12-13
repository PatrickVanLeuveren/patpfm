// The external debts of the "Working, living with parents" prototype as the bank shows them: two monthly
// repayments to other lenders. A car loan of €8,000 from April 2025 over 48 months at 7.9%, and a revolving
// credit with a €2,500 limit, €1,380 drawn, at 9.9%. Today is 13 December 2026. The lenders are made up.
const L = [
  { id: 'car', lender: 'KredietBank', kind: 'Personal loan', purpose: 'Car', icon: '🚗', monthly: 194.9, left: 4968, rate: 7.9, paid: 20, total: 48, last: 'April 2029', interestLeft: 489, since: 'May 2025' },
  { id: 'flex', lender: 'Flexkrediet Noord', kind: 'Revolving credit', purpose: null, icon: '💳', monthly: 50, left: 1380, rate: 9.9, limit: 2500, months: 32, last: 'around August 2029', interestLeft: 190 },
];
const eur = (v, d = 2) => new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: d, minimumFractionDigits: d }).format(v);
const owed = L.reduce((s, l) => s + l.left, 0), monthly = L.reduce((s, l) => s + l.monthly, 0);
