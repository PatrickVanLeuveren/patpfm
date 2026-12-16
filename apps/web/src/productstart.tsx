import { useState } from 'react';
import type { StartChoice, StartPayment } from '@patpfm/api-contract';
import { day, dayLong, money } from './api';
import { t } from './i18n';
import { CADENCE } from './pages';
import { useData } from './usedata';

type Kind = 'mortgage' | 'investment' | 'insurance';

const TEXT: Record<Kind, { pick: string; likely: string; none: string; nothing: string; home?: string }> = {
  mortgage: {
    pick: t('Which payment goes to your lender?'),
    likely: t('These look like a mortgage payment:'),
    none: t('No payment looks like a mortgage yet. Pick the one that goes to your lender:'),
    nothing: t(
      'There is no monthly payment going out to pick yet. Once your bank shows the monthly payment to your lender a few times, it appears here.',
    ),
    home: t(
      'The payment to your lender usually starts within a month or two: payments that started since then are listed first.',
    ),
  },
  investment: {
    pick: t('Which payment goes to your investment account?'),
    likely: t('These look like money going to an investment provider:'),
    none: t('No payment looks like an investment plan yet. Pick the one that goes to your provider:'),
    nothing: t(
      'There is no regular payment going out to pick yet. Once your bank shows a few deposits to your investment account, it appears here.',
    ),
  },
  insurance: {
    pick: t('Which payment goes to your insurer?'),
    likely: t('These look like an insurance premium:'),
    none: t('No payment looks like an insurance yet. Pick the one that goes to your insurer:'),
    nothing: t(
      'There is no regular payment going out to pick yet. Once your bank shows the premium a few times, it appears here.',
    ),
    home: t(
      'The premium of the term life insurance usually starts around the day you get the keys: payments that started since then are listed first.',
    ),
  },
};

/**
 * Starts adding a mortgage, an investment plan or an insurance. Bank data shows the payment, not the
 * product: the user picks the payment it is behind, and answers the question about it on that payment's page.
 */
export function StartProduct({ kind }: { kind: Kind }) {
  const { data, error } = useData<StartChoice>(`/products/start?kind=${kind}`);
  const [all, setAll] = useState(false);
  const text = TEXT[kind];
  if (!data) return <p className={error ? 'error' : 'muted'}>{error ?? t('Loading…')}</p>;
  const { likely, others, homeBought } = data;
  return (
    <div className="start-product" data-start={kind}>
      <h3>{text.pick}</h3>
      {homeBought && text.home && (
        <p className="small" data-home-bought>
          {t('🏡 You bought a home on {date}.', { date: dayLong(homeBought) })} {text.home}{' '}
          {t('Not here yet? Come back once your bank shows it.')}
        </p>
      )}
      {likely.length > 0 && (
        <>
          <p>{text.likely}</p>
          <Payments list={likely} kind={kind} />
        </>
      )}
      {others.length > 0 &&
        (likely.length && !all ? (
          <button className="link" data-start-all onClick={() => setAll(true)}>
            {t('Another payment ({n})', { n: others.length })}
          </button>
        ) : (
          <>
            <p>{likely.length ? t('Your other payments going out:') : text.none}</p>
            <Payments list={others} kind={kind} />
          </>
        ))}
      {!likely.length && !others.length && <p className="muted">{text.nothing}</p>}
    </div>
  );
}

function Payments({ list, kind }: { list: StartPayment[]; kind: Kind }) {
  return (
    <ul className="plain-list start-list">
      {list.map((p) => (
        <li key={p.id}>
          <a href={`#recurring/${p.id}?as=${kind}`}>
            {p.name}
            {p.purpose && <span className="tag purpose">{p.purpose}</span>}
          </a>{' '}
          <span className="muted small">
            {[
              money(p.amount),
              (CADENCE[p.cadence] ?? p.cadence).toLowerCase(),
              p.category,
              p.lastSeen ? t('last on {date}', { date: day(p.lastSeen) }) : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** On the financial picture: where to start a mortgage or investments that are not in the app yet. */
export function AddProducts({ products }: { products?: { mortgage: boolean; investment: boolean } }) {
  if (!products || (products.mortgage && products.investment)) return null;
  return (
    <section className="card add-products" data-add-products>
      <h2>{t('Your mortgage and investments')}</h2>
      <p className="muted small">
        {t(
          'Your bank shows the payments, not the mortgage or the investments behind them. Add them here and each gets its own page in the menu.',
        )}
      </p>
      <div className="row">
        {!products.mortgage && (
          <a className="button" href="#mortgage" data-add="mortgage">
            {t('🏡 Add your mortgage')}
          </a>
        )}
        {!products.investment && (
          <a className="button" href="#investments" data-add="investment">
            {t('📈 Add your investments')}
          </a>
        )}
      </div>
    </section>
  );
}
