import { useState } from 'react';
import type { EnergyLabel, LifeEventView, PurchaseView } from '@patpfm/api-contract';
import { api, money0 } from './api';
import { locale, plural, rich, t } from './i18n';
import { StartProduct } from './productstart';

const LABELS: [EnergyLabel, string][] = [
  ['unknown', t('Not known yet')],
  ['e_g', t('E, F or G')],
  ['c_d', t('C or D')],
  ['a_b', t('A or B')],
  ['a1_a2', t('A+ or A++')],
  ['a3', 'A+++'],
  ['a4', 'A++++'],
];
const YEARS = [1, 5, 10, 15, 20, 30] as const;
/** The figures of the lending norms the indication uses, to name them in the text. */
const NORMS = { year: 2026, nhgLimit: 47_000_000, starterLimit: 55_500_000 };

const euros = (v: string) =>
  Math.round(
    Number(
      String(v)
        .replace(/[^\d,.]/g, '')
        .replace(',', '.'),
    ) * 100,
  );
const asEuros = (c: number | null | undefined) => (c == null ? '' : String(Math.round(c / 100)));
const pct = (n: number) => `${n.toLocaleString(locale, { maximumFractionDigits: 2 })}%`;

/**
 * Buying a home: what you can borrow, the costs of buying, the own money needed and the monthly costs,
 * with a term life insurance for the mortgage. An indication worked out by the backend from what the
 * user fills in; the goal for the costs of buying and the monthly changes of the plan follow it.
 */
export function HomePurchase({ e, onChange }: { e: LifeEventView; onChange: () => void }) {
  const p = e.purchase;
  const [open, setOpen] = useState(!p);
  const [f, setF] = useState({
    price: asEuros(p?.price),
    income: asEuros(p?.income),
    partnerIncome: asEuros(p?.partnerIncome),
    ratePct: p ? String(p.ratePct) : '3.8',
    fixedYears: String(p?.fixedYears ?? 10),
    label: (p?.label ?? 'unknown') as EnergyLabel,
    starter: p?.starter ?? false,
    premium: asEuros(p?.premium),
  });
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const set = (x: Partial<typeof f>) => (setF({ ...f, ...x }), setError(null));
  const save = (ev: React.FormEvent) => {
    ev.preventDefault();
    api(`/life-events/${e.id}/purchase`, {
      method: 'PUT',
      body: {
        price: euros(f.price || '0'),
        income: euros(f.income || '0'),
        partnerIncome: f.partnerIncome.trim() ? euros(f.partnerIncome) : null,
        ratePct: Number(f.ratePct.replace(',', '.')),
        fixedYears: Number(f.fixedYears),
        label: f.label,
        starter: f.starter,
        premium: f.premium.trim() ? euros(f.premium) : null,
      },
    })
      .then(() => (setOpen(false), onChange()))
      .catch((x) => setError({ text: x.message, field: x.field }));
  };
  const clear = () =>
    api(`/life-events/${e.id}/purchase`, { method: 'DELETE' })
      .then(() => (setOpen(true), onChange()))
      .catch((x) => setError({ text: x.message }));
  const bad = (k: string) => (error?.field === k ? 'bad' : '');
  return (
    <div className="home-buy" data-home-buy>
      <h4>{t('What you can borrow')}</h4>
      {p && <Outcome p={p} />}
      {open ? (
        <form className="home-buy-form" onSubmit={save} data-home-buy-form>
          <div className="fields">
            <label>
              {t('Price of the home in €')}
              <input
                inputMode="numeric"
                className={bad('price')}
                value={f.price}
                placeholder="350000"
                onChange={(x) => set({ price: x.target.value })}
              />
            </label>
            <label>
              {t('Your gross income a year in €')}
              <input
                inputMode="numeric"
                className={bad('income')}
                value={f.income}
                placeholder="50000"
                onChange={(x) => set({ income: x.target.value })}
              />
            </label>
            <label>
              {t("Partner's gross income a year in €")}
              <input
                inputMode="numeric"
                className={bad('partnerIncome')}
                value={f.partnerIncome}
                placeholder={t('Only when buying together')}
                onChange={(x) => set({ partnerIncome: x.target.value })}
              />
            </label>
            <label>
              {t('Interest rate in %')}
              <input
                inputMode="decimal"
                className={bad('ratePct')}
                value={f.ratePct}
                onChange={(x) => set({ ratePct: x.target.value })}
              />
            </label>
            <label>
              {t('Rate fixed for')}
              <select value={f.fixedYears} onChange={(x) => set({ fixedYears: x.target.value })}>
                {YEARS.map((y) => (
                  <option key={y} value={y}>
                    {plural(y, '{n} year', '{n} years')}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('Energy label of the home')}
              <select value={f.label} onChange={(x) => set({ label: x.target.value as EnergyLabel })}>
                {LABELS.map(([k, text]) => (
                  <option key={k} value={k}>
                    {text}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('Life insurance premium a month in €')}
              <input
                inputMode="decimal"
                className={bad('premium')}
                value={f.premium}
                placeholder={t('From a quote, e.g. 20')}
                onChange={(x) => set({ premium: x.target.value })}
              />
            </label>
            <label className="wide check">
              <input type="checkbox" checked={f.starter} onChange={(x) => set({ starter: x.target.checked })} />
              <span>{t('Each of us is from 18 to 35 and buys a first home to live in')}</span>
            </label>
          </div>
          {error && <p className="error small">{error.text}</p>}
          <div className="row">
            <button className="primary" data-home-buy-save>
              {t('Work it out')}
            </button>
            {p && (
              <button type="button" className="link" onClick={() => setOpen(false)}>
                {t('Cancel')}
              </button>
            )}
          </div>
        </form>
      ) : (
        <div className="row">
          <button className="link small" onClick={() => setOpen(true)} data-home-buy-change>
            {t('Change the figures')}
          </button>
          <button className="link small" onClick={clear} data-home-buy-clear>
            {t('Clear')}
          </button>
        </div>
      )}
      <p className="muted small">
        {t(
          'An indication by the lending norms of {year}, simplified: a mortgage adviser works out what you can really borrow. It is not advice.',
          { year: NORMS.year },
        )}
      </p>
    </div>
  );
}

/**
 * Once the home is bought: the mortgage and the term life insurance into the app, filled in from what
 * was worked out. The bank shows their payments; the user picks them.
 */
export function AfterBuying({ e }: { e: LifeEventView }) {
  const [picking, setPicking] = useState(false);
  const done = (key: string) => e.checks.some((k) => k.key === key && k.done);
  const p = e.purchase;
  if (!p || e.planned || (done('mortgage') && done('life_insurance'))) return null;
  const r = p.result;
  return (
    <div className="home-after" data-home-after>
      <h4>{t('Now that you bought it')}</h4>
      <ul className="plain-list">
        <li data-home-after="mortgage">
          {done('mortgage') ? (
            rich('✓ Your mortgage is in the app. <a>Mortgage ›</a>', {
              a: (text) => (
                <a href="#mortgage" className="small">
                  {text}
                </a>
              ),
            })
          ) : (
            <>
              <a className="button" href="#mortgage">
                {t('Add your mortgage')}
              </a>{' '}
              <span className="muted small">
                {t(
                  'Pick the payment to your lender: what you worked out ({loan} at {rate}) is filled in, for you to check against your papers.',
                  { loan: money0(r.loan), rate: pct(p.ratePct) },
                )}
              </span>
            </>
          )}
        </li>
        <li data-home-after="life_insurance">
          {done('life_insurance') ? (
            t('✓ Your term life insurance is in the app.')
          ) : (
            <>
              <button onClick={() => setPicking(!picking)} data-home-after-life>
                {t('Add your term life insurance')}
              </button>{' '}
              <span className="muted small">
                {t(
                  'Pick the payment of its premium, so the app shows it with your other insurance: {insured} insured, falling with the mortgage.',
                  { insured: money0(r.lifeInsurance.insured) },
                )}
              </span>
              {picking && <StartProduct kind="insurance" />}
            </>
          )}
        </li>
      </ul>
    </div>
  );
}

function Outcome({ p }: { p: PurchaseView }) {
  const r = p.result;
  const vars = { rate: pct(r.testRatePct), income: money0(r.testIncome), share: pct(r.housingSharePct) };
  const floor = r.testRatePct > p.ratePct;
  return (
    <div className="home-buy-outcome" data-home-buy-outcome>
      <div className="stats three">
        <div className="stat" data-home-buy-loan>
          <span>{t('You can borrow about')}</span>
          <b>{money0(r.loan)}</b>
          <small className="muted">
            {r.loan === 0
              ? t('Fill in a gross income to work it out.')
              : r.limitedBy === 'income'
                ? r.labelExtra
                  ? t('Your income sets the limit, with {extra} more for the energy label.', {
                      extra: money0(r.labelExtra),
                    })
                  : t('Your income sets the limit.')
                : t(
                    'The price sets the limit: a mortgage is at most the value of the home. Your income allows {amount}.',
                    { amount: money0(r.byIncome) },
                  )}
          </small>
        </div>
        <div className="stat" data-home-buy-own>
          <span>{t('Own money needed')}</span>
          <b>{money0(r.ownMoney)}</b>
          <small className="muted">
            {r.priceAboveLoan
              ? t('{above} of the price and {costs} in costs. The goal below saves for it.', {
                  above: money0(r.priceAboveLoan),
                  costs: money0(r.costs.total),
                })
              : t('{costs} in costs. The goal below saves for it.', { costs: money0(r.costs.total) })}
          </small>
        </div>
        <div className="stat" data-home-buy-month>
          <span>{t('A month, after tax')}</span>
          <b>{money0(r.monthlyTotal)}</b>
          <small className="muted">{t('Mortgage and term life insurance. Counted under Every month.')}</small>
        </div>
      </div>
      <details>
        <summary className="small">{t('How it adds up')}</summary>
        <p className="small">
          {p.partnerIncome
            ? floor
              ? t(
                  'A lender tests with {rate} (at least 5% when the rate is fixed for less than ten years): of {income} a year together, {share} may go to the mortgage.',
                  vars,
                )
              : t('A lender tests with {rate}: of {income} a year together, {share} may go to the mortgage.', vars)
            : floor
              ? t(
                  'A lender tests with {rate} (at least 5% when the rate is fixed for less than ten years): of {income} a year, {share} may go to the mortgage.',
                  vars,
                )
              : t('A lender tests with {rate}: of {income} a year, {share} may go to the mortgage.', vars)}{' '}
          {r.labelExtra
            ? t('That allows {amount}, energy label included ({extra}).', {
                amount: money0(r.byIncome),
                extra: money0(r.labelExtra),
              })
            : t('That allows {amount}.', { amount: money0(r.byIncome) })}{' '}
          {r.nhg
            ? t('It fits the National Mortgage Guarantee (up to {limit}), which often gives a lower rate.', {
                limit: money0(NORMS.nhgLimit),
              })
            : r.loan
              ? t('It is above the limit of the National Mortgage Guarantee ({limit}).', {
                  limit: money0(NORMS.nhgLimit),
                })
              : ''}
        </p>
        <table className="room-sum" data-home-buy-costs>
          <tbody>
            <tr>
              <td>
                {t('Transfer tax')}{' '}
                <span className="muted small">
                  {t('2%, none for starters up to a price of {limit}', { limit: money0(NORMS.starterLimit) })}
                </span>
              </td>
              <td className="num">{money0(r.costs.transferTax)}</td>
            </tr>
            {r.nhg && (
              <tr>
                <td>
                  {t('National Mortgage Guarantee')} <span className="muted small">{t('0.4% of the mortgage')}</span>
                </td>
                <td className="num">{money0(r.costs.nhgFee)}</td>
              </tr>
            )}
            <tr>
              <td>
                {t('Notary')} <span className="muted small">{t('an example')}</span>
              </td>
              <td className="num">{money0(r.costs.notary)}</td>
            </tr>
            <tr>
              <td>
                {t('Valuation')} <span className="muted small">{t('an example')}</span>
              </td>
              <td className="num">{money0(r.costs.valuation)}</td>
            </tr>
            <tr>
              <td>
                {t('Mortgage advice')} <span className="muted small">{t('an example')}</span>
              </td>
              <td className="num">{money0(r.costs.advice)}</td>
            </tr>
            <tr className="total">
              <td>{t('Costs of buying')}</td>
              <td className="num">{money0(r.costs.total)}</td>
            </tr>
          </tbody>
        </table>
        <table className="room-sum" data-home-buy-monthly>
          <tbody>
            <tr>
              <td>
                {t('Mortgage payment')}{' '}
                <span className="muted small">
                  {t('the same every month over 30 years, at {rate}', { rate: pct(p.ratePct) })}
                </span>
              </td>
              <td className="num">{money0(r.monthly.gross)}</td>
            </tr>
            <tr>
              <td>
                {t('Interest back from the tax office')}{' '}
                <span className="muted small">
                  {t('at most 37.56% of the interest, after the notional rental value')}
                </span>
              </td>
              <td className="num">−{money0(r.monthly.deduction)}</td>
            </tr>
            <tr>
              <td>
                {t('Term life insurance')}{' '}
                <span className="muted small">
                  {r.lifeInsurance.example
                    ? t('{insured} insured, falling with the mortgage; an example premium', {
                        insured: money0(r.lifeInsurance.insured),
                      })
                    : t('{insured} insured, falling with the mortgage', { insured: money0(r.lifeInsurance.insured) })}
                </span>
              </td>
              <td className="num">{money0(r.lifeInsurance.premium)}</td>
            </tr>
            <tr className="total">
              <td>{t('A month, the first year')}</td>
              <td className="num">{money0(r.monthlyTotal)}</td>
            </tr>
          </tbody>
        </table>
      </details>
    </div>
  );
}
