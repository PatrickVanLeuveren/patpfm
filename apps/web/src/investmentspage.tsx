import { useState } from 'react';
import { api, day, money, money0 } from './api';
import { useData } from './main';
import { Loading } from './pages';

/** Fixed colours per entity, never by rank: four hues, the rest folds into Other. */
const COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)'];
const OTHER = 'var(--muted)';
const ASSET_ORDER = ['shares', 'bonds', 'property'];
const REGION_ORDER = ['north_america', 'europe', 'asia_pacific', 'emerging'];
const signed = (c: number) => `${c >= 0 ? '+' : '−'}${money0(Math.abs(c))}`;
const pctOf = (part: number, whole: number) => (whole ? `${part >= 0 ? '+' : '−'}${Math.abs(Math.round((part / whole) * 1000) / 10).toLocaleString('en-GB')}%` : '');

interface Share { key: string; label: string; value: number; pct: number }
interface Fund { id: string; name: string; asset: string; ter: number; price: number }

/** The Investments page: what the index funds behind the plans are worth, and how the portfolio is spread. */
export function InvestmentsPage() {
  const { data, error, reload } = useData<any>('/investments');
  if (!data) return <Loading error={error} />;
  const t = data.totals, plans: any[] = data.plans;
  // The colour of a fund follows its place in the list of funds, so it stays the same when values move.
  const fundOrder: string[] = data.funds.map((f: Fund) => f.id).filter((id: string) => data.composition?.byFund.some((s: Share) => s.key === id));
  const yours = plans.filter((p) => p.yours);
  return (
    <>
      <div className="page-head"><div><h1>Your investments</h1><p className="muted">The index funds behind your investment plans: what they are worth and how your money is spread, worked out from your deposits and the split you set.</p></div></div>
      {!plans.length ? <NoPlan /> : (
        <>
          {t && (
            <div className="stats" data-invest-totals>
              <Tile label="Worth now" value={money0(t.value)} note={`at the prices of ${day(data.pricesOn)}`} />
              <Tile label="Put in" value={money0(t.putIn)} note="your deposits, minus what came back" />
              <Tile label="Result" value={signed(t.result)} note={`${pctOf(t.result, t.putIn)} on what you put in`} />
              <Tile label="Fund costs a year" value={money0(t.costsYear)} note="ongoing charges, taken from the price" />
            </div>
          )}
          <p className="card notice small" data-invest-emulated>Prices come from an <b>emulated price feed</b>, not from the market: the figures show how it works, not what your funds are really worth.{yours.length ? <> Your provider's app has the real value; you last noted {yours.map((p) => `${money0(p.yours.value)} on ${day(p.yours.on)}`).join(', ')}.</> : null}</p>
          {data.composition && (
            <section className="card" data-invest-composition>
              <h2>How it is spread</h2>
              <Spread title="By fund" rows={data.composition.byFund} color={(k) => colorFor(k, fundOrder)} />
              <Spread title="Shares and bonds" rows={data.composition.byAsset} color={(k) => colorFor(k, ASSET_ORDER)} />
              <Spread title="By region" rows={data.composition.byRegion} color={(k) => colorFor(k, REGION_ORDER)} />
              <p className="muted small">A fund's region spread is the fund house's own, for the whole fund. Shares go up and down more than bonds.</p>
            </section>
          )}
          {plans.map((p) => <PlanCard key={p.id} plan={p} funds={data.funds} fundOrder={fundOrder} reload={reload} />)}
          <p className="muted small">These are your own numbers, not advice. Investing carries risk: the value can go down as well as up.</p>
        </>
      )}
    </>
  );
}

const colorFor = (key: string, order: string[]) => { const i = order.indexOf(key); return i >= 0 && i < COLORS.length ? COLORS[i] : OTHER; };

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return <div className="card stat pic-tile"><span>{label}</span><b>{value}</b><small className="muted">{note}</small></div>;
}

/** One dimension as a single 100% bar, with every part named next to its share and value. */
function Spread({ title, rows, color }: { title: string; rows: Share[]; color: (key: string) => string }) {
  return (
    <figure className="spread" data-spread={title}>
      <figcaption><b>{title}</b></figcaption>
      <div className="spread-bar" role="img" aria-label={`${title}: ${rows.map((r) => `${r.label} ${r.pct}%`).join(', ')}`}>
        {rows.map((r) => <span key={r.key} style={{ flexGrow: r.value, background: color(r.key) }} title={`${r.label}: ${r.pct}%, ${money0(r.value)}`} />)}
      </div>
      <ul className="spread-key">
        {rows.map((r) => <li key={r.key}><i className="key-box" style={{ background: color(r.key) }} aria-hidden="true" /><span>{r.label}</span><b className="num">{r.pct.toLocaleString('en-GB')}%</b><span className="muted num">{money0(r.value)}</span></li>)}
      </ul>
    </figure>
  );
}

function PlanCard({ plan, funds, fundOrder, reload }: { plan: any; funds: Fund[]; fundOrder: string[]; reload: () => void }) {
  const [editing, setEditing] = useState(false);
  return (
    <section className="card plan-card" data-plan={plan.id}>
      <div className="card-head"><h2>{plan.name}{plan.example && <span className="tag">example figures</span>}</h2>
        <a className="small" href={`#recurring/${plan.id}`}>The plan ›</a></div>
      <p className="muted small">{money(plan.monthly)} a month{plan.firstOn ? ` since ${day(plan.firstOn)} ${plan.firstOn.slice(0, 4)}` : ''}; {money0(plan.putIn)} put in so far.</p>
      {editing || !plan.funds ? (
        <SplitForm plan={plan} funds={funds} onDone={() => { setEditing(false); reload(); }} onCancel={plan.funds ? () => setEditing(false) : undefined} />
      ) : (
        <>
          <div className="table-wrap"><table className="mortgage-parts holdings">
            <thead><tr><th>Fund</th><th className="right">Of each deposit</th><th className="right">Units</th><th className="right">Price</th><th className="right">Worth</th><th className="right">Put in</th><th className="right">Result</th></tr></thead>
            <tbody>{plan.funds.map((f: any) => (
              <tr key={f.fund} data-holding={f.fund}>
                <td><i className="key-box" style={{ background: colorFor(f.fund, fundOrder) }} aria-hidden="true" /><b>{f.name}</b><div className="muted small">{f.asset === 'shares' ? 'shares' : f.asset === 'bonds' ? 'bonds' : 'property'} · {funds.find((x) => x.id === f.fund)?.ter.toLocaleString('en-GB')}% costs a year</div></td>
                <td className="right num" data-label="Of each deposit">{f.weight}%</td>
                <td className="right num" data-label="Units">{f.units.toLocaleString('en-GB', { maximumFractionDigits: 4 })}</td>
                <td className="right num" data-label="Price">{money(f.price)}</td>
                <td className="right num" data-label="Worth"><b>{money0(f.value)}</b></td>
                <td className="right num" data-label="Put in">{money0(f.putIn)}</td>
                <td className={`right num ${f.result >= 0 ? 'good-text' : ''}`} data-label="Result">{signed(f.result)}<div className="muted small">{pctOf(f.result, f.putIn)}</div></td>
              </tr>
            ))}</tbody>
          </table></div>
          <p className="muted small">Each deposit buys the funds by this split at that day's price; money that came back sells the same share of each. <button type="button" className="link" onClick={() => setEditing(true)} data-split-change>Change the split</button></p>
        </>
      )}
    </section>
  );
}

/** Which funds a plan buys, and what share of each deposit. */
function SplitForm({ plan, funds, onDone, onCancel }: { plan: any; funds: Fund[]; onDone: () => void; onCancel?: () => void }) {
  const [rows, setRows] = useState<{ fund: string; weight: string }[]>(plan.funds?.map((f: any) => ({ fund: f.fund, weight: String(f.weight) })) ?? [{ fund: funds[0].id, weight: '100' }]);
  const [error, setError] = useState<string | null>(null);
  const total = rows.reduce((s, r) => s + (Number(r.weight) || 0), 0);
  const set = (i: number, k: 'fund' | 'weight', v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    api(`/investments/${plan.id}/funds`, { method: 'PUT', body: { funds: rows.map((r) => ({ fund: r.fund, weight: Number(r.weight) })) } }).then(onDone).catch((err) => setError(err.message));
  };
  const free = funds.filter((f) => !rows.some((r) => r.fund === f.id));
  return (
    <form onSubmit={save} className="split-form" data-split-form>
      <p className="small">{plan.funds ? 'Change which funds your plan buys.' : <>Which index funds does this plan buy? Look it up in your provider's app and set the share of each deposit.</>}</p>
      {rows.map((r, i) => (
        <div className="row split-row" key={i}>
          <select aria-label="Fund" value={r.fund} onChange={(e) => set(i, 'fund', e.target.value)}>
            {funds.filter((f) => f.id === r.fund || !rows.some((x) => x.fund === f.id)).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
          <label className="pct-in"><input inputMode="numeric" aria-label="Share of each deposit, in percent" value={r.weight} onChange={(e) => set(i, 'weight', e.target.value.replace(/[^0-9]/g, ''))} />%</label>
          {rows.length > 1 && <button type="button" className="link" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={`Remove ${funds.find((f) => f.id === r.fund)?.name}`}>Remove</button>}
        </div>
      ))}
      <p className={`small ${total === 100 ? 'muted' : ''}`} data-split-total>Together {total}%{total !== 100 ? ': this must be 100%' : ''}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row split-actions">
        {free.length > 0 && rows.length < 6 && <button type="button" onClick={() => setRows([...rows, { fund: free[0].id, weight: String(Math.max(0, 100 - total)) }])}>Add a fund</button>}
        <button type="submit" className="primary" disabled={total !== 100}>Save the split</button>
        {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
      </div>
      <p className="muted small">The funds are those of a made-up fund house, with emulated prices. The app uses the split for your own overview only.</p>
    </form>
  );
}

function NoPlan() {
  return (
    <section className="card" data-no-plan>
      <h2>No investment plan yet</h2>
      <p>Do you put money into an investment account every month? Open that payment under <a href="#recurring">Recurring</a> and answer <i>Is this an investment plan?</i> with yes. Then come back here to set which funds it buys.</p>
    </section>
  );
}
