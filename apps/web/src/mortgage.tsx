import { useState } from 'react';
import { api, money, money0, monthYear } from './api';

/** "376,155", "376.155" and "376155" are all whole euros; only two digits at the end after a point or comma are cents. */
const euros = (s: string) => {
  const v = s.replace(/[\s€]/g, ''), cents = /[.,]\d{2}$/.test(v) ? v.slice(-2) : '';
  return Number((cents ? v.slice(0, -3) : v).replace(/[.,]/g, '')) * 100 + Number(cents || 0);
};
const percent = (s: string) => Number(s.replace(/[\s%]/g, '').replace(',', '.'));
const asEuros = (cents?: number | null) => (cents ? String(Math.round(cents / 100)) : '');
const asPct = (p?: number | null) => (p == null ? '' : String(p));
const pct = (p: number) => `${p.toFixed(2).replace(/0$/, '')}%`;
/** A date with its year: these are months or years ahead. */
const dateYear = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/**
 * The mortgage behind a recurring payment. Bank data shows only the payment: the app asks whether
 * it is a mortgage, then for three facts from the papers, and shows what follows from them here,
 * in the outlook and in a nudge before the fixed rate ends.
 */
export function MortgagePanel({ s, reload }: { s: any; reload: () => void }) {
  const [editing, setEditing] = useState(false);
  const forget = () => api(`/recurring/${s.id}/product`, { method: 'DELETE' }).then(reload);
  const dismiss = () => api(`/recurring/${s.id}/product`, { method: 'PUT', body: { kind: 'mortgage', dismissed: true } }).then(reload);
  if (editing) return <MortgageForm s={s} onDone={() => { setEditing(false); reload(); }} onBack={() => setEditing(false)} />;
  if (s.product?.kind === 'mortgage' && s.product.view) return <MortgageCard s={s} onEdit={() => setEditing(true)} onForget={forget} />;
  if (s.dismissed) return <p className="muted small" data-mortgage="dismissed">You said this is not a mortgage, so it stays an ordinary recurring payment. <button className="link" onClick={forget}>Undo</button></p>;
  if (s.suggest === 'mortgage') return (
    <section className="card mortgage-ask" data-mortgage="ask">
      <h2>🏠 Is this your mortgage?</h2>
      <p>A monthly payment to a mortgage lender, {money(s.amount)} each month. With three facts from your mortgage papers the app shows what is left to repay, and warns you before the payment changes when your fixed rate ends.</p>
      <div className="row"><button className="primary" onClick={() => setEditing(true)}>Yes, add the facts</button><button onClick={dismiss}>It is not</button></div>
    </section>
  );
  return null;
}

function MortgageCard({ s, onEdit, onForget }: { s: any; onEdit: () => void; onForget: () => void }) {
  const f = s.product.facts, v = s.product.view;
  const years = v.monthsLeft ? Math.floor(v.monthsLeft / 12) : 0, months = v.monthsLeft ? v.monthsLeft % 12 : 0;
  const soon = v.newPayment != null && v.monthsToRateEnd <= 12;
  return (
    <section className="card mortgage" data-mortgage="card">
      <div className="card-head"><h2>Your mortgage</h2><span className="tag">{s.product.example ? 'example figures' : 'from your own figures'}</span></div>
      <table className="facts-table"><tbody>
        <tr><td>Still to repay</td><td className="right"><b>{money0(f.balance)}</b></td></tr>
        <tr><td>Of each payment</td><td className="right">{money0(v.interest)} interest, {money0(v.repayment)} repayment</td></tr>
        <tr><td>Rate</td><td className="right">{pct(f.ratePct)}, {v.rateEnded ? 'the fixed period ended on' : 'fixed until'} {dateYear(f.fixedUntil)}</td></tr>
        <tr><td>Mortgage-free</td><td className="right">{v.payoffDate ? <>{monthYear(v.payoffDate)} <span className="muted small">({years} years{months ? ` ${months} months` : ''} to go at this payment)</span></> : 'never at this payment: it does not cover the interest'}</td></tr>
        {v.ltv != null && <tr><td>Loan to value</td><td className="right"><b>{v.ltv}%</b> <span className="muted small">· {money0(v.equity)} of the home is yours</span></td></tr>}
      </tbody></table>
      {soon && <div className="notice mortgage-warn" data-mortgage-warn>
        <h3>Your fixed rate ends {v.monthsToRateEnd <= 1 ? 'next month' : `in ${v.monthsToRateEnd} months`}.</h3>
        <p>At {pct(v.newRatePct)}{v.newRateIsExample ? ' (what a new 10-year fixed rate costs in this example)' : ' (the rate you expect)'} your payment would be about <b>{money0(v.newPayment)}</b>: <b>{v.change >= 0 ? '+' : '−'}{money0(Math.abs(v.change))}</b> a month. Your outlook counts with the new amount from {dateYear(f.fixedUntil)}.</p>
      </div>}
      {v.rateEnded && <div className="notice"><p>Your fixed period ended. Enter the rate your lender gave you, so the figures and the outlook stay right.</p></div>}
      <p className="muted small">Worked out from the facts you entered and the payment in your transactions, as an annuity. Calculations, not advice: your lender's offer decides.</p>
      <div className="row"><button onClick={onEdit}>Change the figures</button><button className="link" onClick={() => confirm('Forget the mortgage facts? It stays an ordinary recurring payment.') && onForget()}>Not a mortgage</button></div>
    </section>
  );
}

function MortgageForm({ s, onDone, onBack }: { s: any; onDone: () => void; onBack: () => void }) {
  const f = s.product?.facts ?? {};
  const [balance, setBalance] = useState(asEuros(f.balance));
  const [rate, setRate] = useState(asPct(f.ratePct));
  const [until, setUntil] = useState(f.fixedUntil ?? '');
  const [home, setHome] = useState(asEuros(f.homeValue));
  const [newRate, setNewRate] = useState(asPct(f.newRatePct));
  const [example, setExample] = useState<boolean>(!!s.product?.example);
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const fill = () => {
    const e = s.example;
    setBalance(asEuros(e.balance)); setRate(asPct(e.ratePct)); setUntil(e.fixedUntil); setHome(asEuros(e.homeValue)); setNewRate(''); setExample(true); setError(null);
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const facts = { balance: euros(balance), ratePct: percent(rate), fixedUntil: until, homeValue: home.trim() ? euros(home) : null, newRatePct: newRate.trim() ? percent(newRate) : null };
    api(`/recurring/${s.id}/product`, { method: 'PUT', body: { kind: 'mortgage', facts, example } }).then(onDone).catch((x) => setError({ text: x.message, field: x.field }));
  };
  const bad = (k: string) => (error?.field === k ? 'bad' : '');
  return (
    <form className="card mortgage-form" data-mortgage="form" onSubmit={save}>
      <h2>Three facts from your mortgage papers</h2>
      <p className="muted">Your lender's yearly statement has them. Only you see these; change them whenever new figures come.</p>
      <div className="mortgage-fields">
        <label>Still to repay<input className={bad('balance')} inputMode="decimal" placeholder="€ 376,000" value={balance} onChange={(e) => { setBalance(e.target.value); setExample(false); }} required /></label>
        <label>Interest rate<input className={bad('ratePct')} inputMode="decimal" placeholder="1.9 %" value={rate} onChange={(e) => { setRate(e.target.value); setExample(false); }} required /></label>
        <label>Rate fixed until<input className={bad('fixedUntil')} type="date" value={until} onChange={(e) => { setUntil(e.target.value); setExample(false); }} required /></label>
        <label>Home value <span className="muted small">(optional)</span><input className={bad('homeValue')} inputMode="decimal" placeholder="WOZ value" value={home} onChange={(e) => setHome(e.target.value)} /></label>
        <label>Rate after that <span className="muted small">(optional)</span><input className={bad('newRatePct')} inputMode="decimal" placeholder={`${asPct(s.exampleNewRate)} % if you leave it empty`} value={newRate} onChange={(e) => setNewRate(e.target.value)} /></label>
      </div>
      {s.example && <p className="muted small">No papers at hand? <button type="button" className="link" data-mortgage-example onClick={fill}>Fill in example figures</button> that fit your payment of {money(s.amount)}.</p>}
      {error && <p className="error">{error.text}</p>}
      <div className="row"><button className="primary">Save</button><button type="button" onClick={onBack}>Back</button></div>
    </form>
  );
}
