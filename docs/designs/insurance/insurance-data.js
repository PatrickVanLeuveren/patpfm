// The insurance of the "Living together, renting" prototype as the bank shows it: three monthly direct
// debits. The health insurance rose on 1 January 2026; the insurer's letter for 2027 says €159.95, and two
// deductible bills were collected this year. Today is 13 December 2026.
const P = [
  { id: 'zorg', name: 'Zorgzeker', icon: '🩺', covers: ['Health'], monthly: 152.8, was: 144.95, changedOn: '1 Jan 2026', next: 159.95, nextFrom: '1 January 2027',
    deductible: 385, used: [['18 Apr', 128.4], ['23 Sep', 96.1]], renews: '1 January', note: 'You can switch until 31 December' },
  { id: 'auto', name: 'AutoPolis Direct', icon: '🚗', covers: ['Car'], monthly: 61.3, renews: '1 March 2027', note: 'Renews in 11 weeks' },
  { id: 'unie', name: 'Verzekeraar Unie', icon: '🛡️', covers: ['Liability', 'Contents'], monthly: 21.9, renews: '1 May 2027' },
];
const eur = (v, d = 2) => new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: d, minimumFractionDigits: d }).format(v);
const total = P.reduce((s, p) => s + p.monthly, 0);
const used = (p) => (p.used ?? []).reduce((s, [, v]) => s + v, 0);
