import { useState } from 'react';
import { api, day, money, money0, monthYear, todayIs } from './api';
import { locale, rich, t } from './i18n';
import { Band, Bars } from './charts';
import { useData } from './usedata';

/** A merchant's logo; the category emoji when there is none or it does not load. */
export function Logo({ src, icon, big }: { src?: string | null; icon: string; big?: boolean }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className={`ava ${big ? 'big' : ''} ${src && !broken ? 'logo' : ''}`}>
      {src && !broken ? (
        <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
      ) : (
        icon
      )}
    </span>
  );
}

/** OpenStreetMap, centred on the place. The map is loaded from openstreetmap.org, which then sees this location. */
export function MapView({ lat, lon, title }: { lat: number; lon: number; title: string }) {
  const d = 0.004;
  const box = [lon - d, lat - d / 2, lon + d, lat + d / 2].map((v) => v.toFixed(5)).join(',');
  return (
    <figure className="map">
      <iframe
        title={t('Map: {title}', { title })}
        loading="lazy"
        referrerPolicy="no-referrer"
        src={`https://www.openstreetmap.org/export/embed.html?bbox=${box}&layer=mapnik&marker=${lat.toFixed(5)},${lon.toFixed(5)}`}
      />
      <figcaption className="muted small">
        {rich('<a>Open a larger map ↗</a> · © OpenStreetMap contributors', {
          a: (text) => (
            <a
              href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`}
              target="_blank"
              rel="noreferrer"
            >
              {text}
            </a>
          ),
        })}
      </figcaption>
    </figure>
  );
}

const FIELDS: [string, string, string][] = [
  ['name', t('Name'), 'Bakkerij Zon'],
  ['logoUrl', t('Logo (https://… image)'), 'https://…/logo.png'],
  ['website', t('Website'), 'https://…'],
  ['address', t('Address'), t('Street and number')],
  ['city', t('City'), ''],
  ['latitude', t('Latitude'), '52.3702'],
  ['longitude', t('Longitude'), '4.8952'],
  ['descriptors', t('Texts on the bank statement (comma separated)'), 'BAKKERIJ ZON, BAKK ZON'],
];
const toRecord = (f: Record<string, string>) => ({
  name: f.name,
  logoUrl: f.logoUrl || null,
  website: f.website || null,
  address: f.address || null,
  city: f.city || null,
  latitude: f.latitude === '' ? null : Number(f.latitude.replace(',', '.')),
  longitude: f.longitude === '' ? null : Number(f.longitude.replace(',', '.')),
  categoryCode: f.categoryCode || undefined,
  descriptors: f.descriptors
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
});
const emptyMerchant = {
  name: '',
  logoUrl: '',
  website: '',
  address: '',
  city: '',
  latitude: '',
  longitude: '',
  descriptors: '',
  categoryCode: '',
};

function MerchantFields({ form, set }: { form: Record<string, string>; set: (f: Record<string, string>) => void }) {
  const cats = useData<any[]>('/categories');
  return (
    <div className="fields">
      {FIELDS.map(([k, label, ph]) => (
        <label key={k} className={k === 'descriptors' || k === 'logoUrl' ? 'wide' : ''}>
          {label}
          <input
            value={form[k]}
            placeholder={ph}
            inputMode={k === 'latitude' || k === 'longitude' ? 'decimal' : undefined}
            onChange={(e) => set({ ...form, [k]: e.target.value })}
          />
        </label>
      ))}
      <label>
        {t('Usual category')}
        <select value={form.categoryCode} onChange={(e) => set({ ...form, categoryCode: e.target.value })}>
          <option value="">{t('Leave as it is')}</option>
          {(cats.data ?? [])
            .filter((c) => c.kind !== 'transfer')
            .map((c) => (
              <option key={c.id} value={c.path}>
                {'  '.repeat(c.level - 1)}
                {c.icon} {c.name}
              </option>
            ))}
        </select>
      </label>
    </div>
  );
}

/** The merchant behind a transaction: logo, name, address and a map when the place is known. Administrators can fill it in. */
export function MerchantCard({ tx, canEdit, onChange }: { tx: any; canEdit: boolean; onChange: () => void }) {
  const known = tx.merchant !== 'Unknown';
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState('');
  const open = async () => {
    if (!known)
      return setForm({ ...emptyMerchant, name: (tx.counterparty ?? '').trim(), descriptors: tx.descriptor ?? '' });
    const m = await api(`/merchants/${tx.merchantId}`);
    setForm({
      name: m.name,
      logoUrl: m.logoUrl ?? '',
      website: m.website ?? '',
      address: m.address ?? '',
      city: m.city ?? '',
      latitude: m.latitude?.toString() ?? '',
      longitude: m.longitude?.toString() ?? '',
      descriptors: '',
      categoryCode: '',
    });
  };
  const save = () =>
    api(known ? `/merchants/${tx.merchantId}` : '/merchants', {
      method: known ? 'PATCH' : 'POST',
      body: toRecord(form!),
    })
      .then(() => {
        setForm(null);
        setError('');
        onChange();
      })
      .catch((e) => setError(e.message));
  const place = [tx.merchantAddress, tx.merchantCity].filter(Boolean).join(', ');
  return (
    <section className="card merchant">
      <div className="row between">
        <h2>{t('Merchant')}</h2>
        {canEdit && !form && <button onClick={open}>{known ? t('Edit') : t('+ Add this merchant')}</button>}
      </div>
      {known ? (
        <div className="row">
          <Logo src={tx.merchantLogo} icon={tx.icon} big />
          <div>
            <a className="plain merchant-name" href={`#merchant/${tx.merchantId}`}>
              <b>{tx.merchant}</b> ›
            </a>
            {place && <div className="muted small">📍 {place}</div>}
            {tx.merchantWebsite && (
              <div className="small">
                <a href={tx.merchantWebsite} target="_blank" rel="noreferrer">
                  {tx.merchantWebsite.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')} ↗
                </a>
              </div>
            )}
          </div>
        </div>
      ) : (
        <p className="muted">
          {canEdit
            ? t(
                'Not recognised yet. Add the merchant and every payment with the same text on the statement gets its name, logo and place.',
              )
            : t('Not recognised yet. An administrator can add it.')}
        </p>
      )}
      {form && (
        <>
          <MerchantFields form={form} set={setForm} />
          {known && <p className="muted small">{t('Leave the statement texts empty to keep the existing ones.')}</p>}
          {error && <p className="error">{error}</p>}
          <div className="row">
            <button className="primary" disabled={!form.name.trim()} onClick={save}>
              {t('Save')}
            </button>
            <button
              onClick={() => {
                setForm(null);
                setError('');
              }}
            >
              {t('Cancel')}
            </button>
          </div>
        </>
      )}
      {known && tx.latitude != null && tx.longitude != null && (
        <MapView lat={tx.latitude} lon={tx.longitude} title={tx.merchant} />
      )}
      {known && tx.latitude == null && !form && (
        <p className="muted small">{t('No location known for this merchant.')}</p>
      )}
    </section>
  );
}

// ───────────── Manual entry for the three feeds ─────────────

const today = todayIs;
const EXAMPLES: Record<string, string> = {
  transactions: `[{"transactionId": "tx-1001", "accountRef": "NL00BANK0123456789", "bookingDate": "${today()}", "amount": -1250, "currency": "EUR", "description": "BEA Bakkerij Zon", "counterpartyName": "Bakkerij Zon"}]`,
  categories: `[{"transactionId": "tx-1001", "scheme": "pfm", "code": "living.groceries", "confidence": 0.9, "sourceSystem": "bank"}]`,
  'direct-debits': `[{"directDebitId": "dd-2001", "accountRef": "NL00BANK0123456789", "creditorName": "NoordEnergie", "amount": 23150, "collectionDate": "${today()}", "description": "Invoice 2026-12"}]`,
  'payment-orders': `[{"orderId": "po-3001", "accountRef": "NL00BANK0123456789", "counterpartyName": "Landlord", "amount": 95000, "executionDate": "${today()}", "frequency": "monthly"}]`,
  merchants: `[{"name": "Bakkerij Zon", "logoUrl": "https://example.com/logo.png", "website": "https://example.com", "latitude": 52.3702, "longitude": 4.8952, "address": "Dam 1", "city": "Amsterdam", "categoryCode": "living.groceries", "descriptors": ["BAKKERIJ ZON"]}]`,
};
const summary = (feed: string, r: any) => {
  const parts =
    feed === 'direct-debits' || feed === 'payment-orders'
      ? [
          t('{n} added', { n: r.added }),
          r.updated && t('{n} updated', { n: r.updated }),
          r.cancelled && t('{n} cancelled', { n: r.cancelled }),
          r.unknownAccount && t('{n} for an account you do not have', { n: r.unknownAccount }),
          r.alreadySettled && t('{n} already collected', { n: r.alreadySettled }),
        ]
      : feed === 'transactions'
        ? [
            t('{n} added', { n: r.inserted }),
            r.booked && t('{n} reservations became bookings', { n: r.booked }),
            r.duplicates && t('{n} already known', { n: r.duplicates }),
            r.unknownAccount && t('{n} for an account you do not have', { n: r.unknownAccount }),
            r.categoriesApplied && t('{n} categories applied', { n: r.categoriesApplied }),
          ]
        : feed === 'categories'
          ? [
              t('{n} applied', { n: r.applied }),
              r.kept && t('{n} kept (you chose the category yourself)', { n: r.kept }),
              r.waiting && t('{n} waiting for a transaction that has not arrived', { n: r.waiting }),
            ]
          : [
              t('{n} added', { n: r.created }),
              t('{n} updated', { n: r.updated }),
              r.matched && t('{n} earlier payments now carry the merchant', { n: r.matched }),
            ];
  return [
    ...parts.filter(Boolean),
    ...(r.rejected ?? []).map((x: any) => t('record {n} refused: {error}', { n: x.index + 1, error: x.error })),
  ].join(' · ');
};

/** Hand entry for what will arrive over Kafka: one form per topic, or the records themselves as JSON. */
export function Feeds() {
  const info = useData<any>('/feeds');
  const cats = useData<any[]>('/categories');
  const [feed, setFeed] = useState('transactions');
  const [json, setJson] = useState(false);
  const [raw, setRaw] = useState('');
  const [tx, setTx] = useState({
    transactionId: '',
    accountRef: '',
    bookingDate: today(),
    sign: '-1',
    amount: '',
    description: '',
    counterpartyName: '',
    categoryCode: '',
    status: 'BOOKED',
  });
  const [cat, setCat] = useState({ transactionId: '', code: '', confidence: '' });
  const [mer, setMer] = useState<Record<string, string>>(emptyMerchant);
  const [due, setDue] = useState({
    id: '',
    accountRef: '',
    name: '',
    amount: '',
    date: today(),
    frequency: 'once',
    endDate: '',
    description: '',
  });
  const [out, setOut] = useState<{ ok: boolean; text: string } | null>(null);
  if (!info.data) return null;
  const tabs: [string, string][] = [
    ['transactions', t('Transaction')],
    ['direct-debits', t('Direct debit')],
    ['payment-orders', t('Payment order')],
    ['categories', t('Category')],
    ...(info.data.merchantsAllowed ? [['merchants', t('Merchant')] as [string, string]] : []),
  ];
  const leaf = (cats.data ?? []).filter((c) => c.kind !== 'transfer' && !cats.data!.some((x) => x.parentId === c.id));
  const record = () =>
    feed === 'transactions'
      ? {
          transactionId: tx.transactionId.trim() || `manual-${Date.now()}`,
          accountRef: tx.accountRef || info.data.accounts[0]?.ref,
          bookingDate: tx.bookingDate,
          status: tx.status,
          operation: 'UPSERT',
          amount: Number(tx.sign) * Math.round(Number(tx.amount.replace(',', '.')) * 100),
          currency: 'EUR',
          description: tx.description,
          counterpartyName: tx.counterpartyName || undefined,
          category: tx.categoryCode ? { scheme: 'pfm', code: tx.categoryCode } : undefined,
        }
      : feed === 'direct-debits'
        ? {
            directDebitId: due.id.trim() || `dd-${Date.now()}`,
            accountRef: due.accountRef || info.data.accounts[0]?.ref,
            creditorName: due.name.trim(),
            amount: Math.round(Number(due.amount.replace(',', '.')) * 100),
            currency: 'EUR',
            collectionDate: due.date,
            description: due.description || undefined,
          }
        : feed === 'payment-orders'
          ? {
              orderId: due.id.trim() || `po-${Date.now()}`,
              accountRef: due.accountRef || info.data.accounts[0]?.ref,
              counterpartyName: due.name.trim(),
              amount: Math.round(Number(due.amount.replace(',', '.')) * 100),
              currency: 'EUR',
              executionDate: due.date,
              frequency: due.frequency,
              endDate: due.frequency !== 'once' && due.endDate ? due.endDate : undefined,
              description: due.description || undefined,
            }
          : feed === 'categories'
            ? {
                transactionId: cat.transactionId.trim(),
                scheme: 'pfm',
                code: cat.code,
                confidence: cat.confidence === '' ? undefined : Number(cat.confidence.replace(',', '.')),
                sourceSystem: 'manual',
              }
            : toRecord(mer);
  const ready = json
    ? raw.trim() !== ''
    : feed === 'transactions'
      ? Number(tx.amount.replace(',', '.')) > 0 && tx.description.trim() !== '' && info.data.accounts.length > 0
      : feed === 'direct-debits' || feed === 'payment-orders'
        ? Number(due.amount.replace(',', '.')) > 0 && due.name.trim() !== '' && info.data.accounts.length > 0
        : feed === 'categories'
          ? cat.transactionId.trim() !== '' && cat.code !== ''
          : mer.name.trim() !== '';
  const send = async () => {
    let records: unknown;
    try {
      records = json ? JSON.parse(raw) : [record()];
    } catch {
      return setOut({ ok: false, text: t('This is not valid JSON.') });
    }
    if (!Array.isArray(records)) records = [records];
    try {
      const r = await api(`/feeds/${feed}`, { method: 'POST', body: { records } });
      setOut({ ok: !(r.rejected ?? []).length, text: summary(feed, r) });
      if (!json && feed === 'transactions')
        setTx({ ...tx, transactionId: '', amount: '', description: '', counterpartyName: '' });
      if (!json && (feed === 'direct-debits' || feed === 'payment-orders'))
        setDue({ ...due, id: '', name: '', amount: '', description: '' });
    } catch (e: any) {
      setOut({ ok: false, text: e.message });
    }
  };
  return (
    <section className="card feeds">
      <h2>{t('Data feeds')}</h2>
      <p className="muted small">
        {t(
          'Transactions, announced direct debits, scheduled payment orders, categories and merchant data normally arrive as a stream. Here you enter the same records by hand; they are handled exactly as streamed ones.',
        )}
      </p>
      <div className="row between">
        <div className="seg">
          {tabs.map(([k, v]) => (
            <button
              key={k}
              className={k === feed ? 'on' : ''}
              onClick={() => {
                setFeed(k);
                setOut(null);
                setRaw('');
              }}
            >
              {v}
            </button>
          ))}
        </div>
        <label className="inline muted small">
          <input
            type="checkbox"
            checked={json}
            onChange={(e) => {
              setJson(e.target.checked);
              setOut(null);
            }}
          />{' '}
          {t('Paste records as JSON')}
        </label>
      </div>
      <p className="muted small">
        {rich('Topic <code>{topic}</code> · <code>POST /api/feeds/{feed}</code>', {
          code: (text) => <code>{text}</code>,
          topic: info.data.topics[feed],
          feed,
        })}
      </p>
      {json ? (
        <>
          <textarea
            rows={7}
            spellCheck={false}
            value={raw}
            placeholder={EXAMPLES[feed]}
            onChange={(e) => setRaw(e.target.value)}
          />
          <p className="muted small">
            {t('A list of records, at most 5000.')}{' '}
            <button className="link" onClick={() => setRaw(EXAMPLES[feed])}>
              {t('Fill in an example')}
            </button>
          </p>
        </>
      ) : feed === 'transactions' ? (
        <div className="fields">
          <label>
            {t('Account')}
            <select value={tx.accountRef} onChange={(e) => setTx({ ...tx, accountRef: e.target.value })}>
              {info.data.accounts.map((a: any) => (
                <option key={a.ref} value={a.ref}>
                  {a.name} · {a.ref}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('Date')}
            <input type="date" value={tx.bookingDate} onChange={(e) => setTx({ ...tx, bookingDate: e.target.value })} />
          </label>
          <label>
            {t('Kind')}
            <select value={tx.sign} onChange={(e) => setTx({ ...tx, sign: e.target.value })}>
              <option value="-1">{t('Payment (money out)')}</option>
              <option value="1">{t('Income (money in)')}</option>
            </select>
          </label>
          <label>
            {t('Amount in euros')}
            <input
              inputMode="decimal"
              placeholder="12,50"
              value={tx.amount}
              onChange={(e) => setTx({ ...tx, amount: e.target.value })}
            />
          </label>
          <label className="wide">
            {t('Description, as on the statement')}
            <input
              placeholder={t('BEA Bakkerij Zon')}
              value={tx.description}
              onChange={(e) => setTx({ ...tx, description: e.target.value })}
            />
          </label>
          <label>
            {t('Counterparty')}
            <input value={tx.counterpartyName} onChange={(e) => setTx({ ...tx, counterpartyName: e.target.value })} />
          </label>
          <label>
            {t('Category (optional)')}
            <select value={tx.categoryCode} onChange={(e) => setTx({ ...tx, categoryCode: e.target.value })}>
              <option value="">{t('Let the app decide')}</option>
              {leaf.map((c) => (
                <option key={c.id} value={c.path}>
                  {c.icon} {c.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('State')}
            <select value={tx.status} onChange={(e) => setTx({ ...tx, status: e.target.value })}>
              <option value="BOOKED">{t('Booking (final)')}</option>
              <option value="PENDING">{t('Reservation (not final yet)')}</option>
            </select>
          </label>
          <label>
            {t('Transaction id (optional)')}
            <input
              placeholder={t('made up when left empty')}
              value={tx.transactionId}
              onChange={(e) => setTx({ ...tx, transactionId: e.target.value })}
            />
          </label>
          <p className="muted small wide">
            {t(
              'A reservation becomes a booking when you send the same transaction id again as a booking, with the final date and amount. A booking is final. A booking that matches an announced direct debit or a scheduled order settles it.',
            )}
          </p>
        </div>
      ) : feed === 'direct-debits' || feed === 'payment-orders' ? (
        <div className="fields">
          <label>
            {t('Account')}
            <select value={due.accountRef} onChange={(e) => setDue({ ...due, accountRef: e.target.value })}>
              {info.data.accounts.map((a: any) => (
                <option key={a.ref} value={a.ref}>
                  {a.name} · {a.ref}
                </option>
              ))}
            </select>
          </label>
          <label>
            {feed === 'direct-debits' ? t('Who collects it') : t('Who you pay')}
            <input
              placeholder={feed === 'direct-debits' ? t('NoordEnergie') : t('Landlord')}
              value={due.name}
              onChange={(e) => setDue({ ...due, name: e.target.value })}
            />
          </label>
          <label>
            {t('Amount in euros')}
            <input
              inputMode="decimal"
              placeholder="231,50"
              value={due.amount}
              onChange={(e) => setDue({ ...due, amount: e.target.value })}
            />
          </label>
          <label>
            {feed === 'direct-debits' ? t('Collection date') : t('First or next date')}
            <input type="date" value={due.date} onChange={(e) => setDue({ ...due, date: e.target.value })} />
          </label>
          {feed === 'payment-orders' && (
            <label>
              {t('How often')}
              <select value={due.frequency} onChange={(e) => setDue({ ...due, frequency: e.target.value })}>
                {[
                  ['once', t('Once')],
                  ['weekly', t('Weekly')],
                  ['four_weekly', t('Every 4 weeks')],
                  ['monthly', t('Monthly')],
                  ['quarterly', t('Quarterly')],
                  ['half_yearly', t('Half-yearly')],
                  ['yearly', t('Yearly')],
                ].map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          )}
          {feed === 'payment-orders' && due.frequency !== 'once' && (
            <label>
              {t('Until (optional)')}
              <input type="date" value={due.endDate} onChange={(e) => setDue({ ...due, endDate: e.target.value })} />
            </label>
          )}
          <label className="wide">
            {feed === 'direct-debits' ? t('Invoice or description (optional)') : t('Description (optional)')}
            <input value={due.description} onChange={(e) => setDue({ ...due, description: e.target.value })} />
          </label>
          <label>
            {feed === 'direct-debits' ? t('Direct debit id (optional)') : t('Order id (optional)')}
            <input
              placeholder={t('made up when left empty')}
              value={due.id}
              onChange={(e) => setDue({ ...due, id: e.target.value })}
            />
          </label>
          <p className="muted small wide">
            {feed === 'direct-debits'
              ? t(
                  'An announced direct debit takes the place of the predicted payment to the same party around that date, with the exact amount.',
                )
              : t(
                  'A scheduled order counts in your outlook on each of its dates, and takes the place of predicted payments to the same party.',
                )}{' '}
            {t('Send the same id again to change it.')}
          </p>
        </div>
      ) : feed === 'categories' ? (
        <div className="fields">
          <label className="wide">
            {t('Transaction id')}
            <input
              placeholder={t('The id the transaction came in with; shown as Reference on its page')}
              value={cat.transactionId}
              onChange={(e) => setCat({ ...cat, transactionId: e.target.value })}
            />
          </label>
          <label>
            {t('Category')}
            <select value={cat.code} onChange={(e) => setCat({ ...cat, code: e.target.value })}>
              <option value="">{t('Choose…')}</option>
              {leaf.map((c) => (
                <option key={c.id} value={c.path}>
                  {c.icon} {c.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('Confidence 0–1 (optional)')}
            <input
              inputMode="decimal"
              placeholder="0.9"
              value={cat.confidence}
              onChange={(e) => setCat({ ...cat, confidence: e.target.value })}
            />
          </label>
        </div>
      ) : (
        <MerchantFields form={mer} set={setMer} />
      )}
      {!json && feed === 'transactions' && !info.data.accounts.length && (
        <p className="error">{t('Add an account first.')}</p>
      )}
      <div className="row">
        <button className="primary" disabled={!ready} onClick={send}>
          {json ? t('Send records') : t('Send record')}
        </button>
        {out && <span className={out.ok ? 'ok small' : 'error small'}>{out.text}</span>}
      </div>
    </section>
  );
}

// ───────────── Seasonal forecast ─────────────

const SHAPES: Record<string, string> = {
  too_short: t('There is too little history to see a pattern yet, so the range is wide.'),
  steady: t('Your months look much alike, so the range is narrow.'),
  seasonal: t('The time of year clearly matters here; the forecast follows your own seasons.'),
  trending: t('Your months are drifting in one direction; the forecast follows that, carefully.'),
  irregular: t('Your months differ a lot without a clear pattern, so the range is wide.'),
};
const certaintyWord = (c: number) => (c >= 0.7 ? t('High') : c >= 0.4 ? t('Medium') : t('Low'));

/** Spending (or income) per month: what happened, what to expect, and how sure that is. */
export function Seasonal() {
  const cats = useData<any[]>('/categories');
  const [category, setCategory] = useState('');
  const [direction, setDirection] = useState('out');
  const [view, setView] = useState('months');
  const { data, error } = useData<any>(
    `/seasonal?months=6&direction=${direction}${category ? `&category=${category}` : ''}`,
  );
  const out = direction === 'out';
  const now = data?.forecast[0];
  const next = data?.forecast[1];
  const peak =
    data && data.shape === 'seasonal'
      ? data.factors.map((f: number, m: number) => ({ f, m })).sort((a: any, b: any) => b.f - a.f)[0]
      : null;
  const monthName = (m: number) =>
    new Date(Date.UTC(2026, m, 1)).toLocaleDateString(locale, { month: 'long', timeZone: 'UTC' });
  return (
    <section className="card seasonal">
      <div className="row between">
        <h2>{t('Your rhythm and what to expect')}</h2>
        <div className="row">
          <div className="seg">
            <button className={direction === 'out' ? 'on' : ''} onClick={() => setDirection('out')}>
              {t('Spending')}
            </button>
            <button className={direction === 'in' ? 'on' : ''} onClick={() => setDirection('in')}>
              {t('Income')}
            </button>
          </div>
          <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t('Category')}>
            <option value="">{t('All categories')}</option>
            {(cats.data ?? [])
              .filter((c) => c.kind !== 'transfer' && c.level <= 3)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {'  '.repeat(c.level - 1)}
                  {c.icon} {c.name}
                </option>
              ))}
          </select>
        </div>
      </div>
      <div className="seg views">
        {[
          ['months', t('Months')],
          ['weeks', t('Weeks')],
          ['month', t('Within the month')],
          ['weekdays', t('Weekdays')],
        ].map(([k, v]) => (
          <button key={k} className={k === view ? 'on' : ''} onClick={() => setView(k)}>
            {v}
          </button>
        ))}
      </div>
      {view !== 'months' ? (
        <Rhythm view={view} query={`direction=${direction}${category ? `&category=${category}` : ''}`} out={out} />
      ) : !data ? (
        <p className={error ? 'error' : 'muted'}>{error ?? t('Loading…')}</p>
      ) : !data.months ? (
        <p className="muted">{t('This needs at least one complete month of transactions.')}</p>
      ) : (
        <>
          <div className="stats three">
            <div className="stat">
              <span>{t('This month, expected')}</span>
              <b>{money0(now.expected)}</b>
              <small className="muted">
                {t('likely {low} to {high} · so far {amount}', {
                  low: money0(now.low),
                  high: money0(now.high),
                  amount: money0(data.current.amount),
                })}
              </small>
            </div>
            <div className="stat">
              <span>{monthYear(next.month)}</span>
              <b>{money0(next.expected)}</b>
              <small className="muted">
                {t('likely {low} to {high}', { low: money0(next.low), high: money0(next.high) })}
              </small>
            </div>
            <div className="stat">
              <span>{t('Certainty')}</span>
              <b>{certaintyWord(data.certainty)}</b>
              <span className="meter" role="img" aria-label={t('{n} percent', { n: Math.round(data.certainty * 100) })}>
                <i style={{ width: `${Math.round(data.certainty * 100)}%` }} />
              </span>
              <small className="muted">{t('from {n} months of history', { n: data.months })}</small>
            </div>
          </div>
          <Band
            history={data.history.slice(-24).map((h: any) => ({ x: h.month, y: h.amount }))}
            forecast={data.forecast.map((f: any) => ({ x: f.month, y: f.expected, low: f.low, high: f.high }))}
            now={{ x: data.current.month, y: data.current.amount }}
            format={money0}
            label={(x) =>
              new Date(x + 'T00:00:00Z').toLocaleDateString(locale, {
                month: 'short',
                year: '2-digit',
                timeZone: 'UTC',
              })
            }
          />
          <p className="muted small">
            {[
              SHAPES[data.shape],
              peak &&
                peak.f > 1.1 &&
                t('{month} is usually your heaviest month (about {percent}% above an average month).', {
                  month: monthName(peak.m),
                  percent: Math.round((peak.f - 1) * 100),
                }),
              data.current.amount > now.high &&
                t('This month is already above the usual range for {month}.', {
                  month: monthName(new Date(now.month).getUTCMonth()),
                }),
              out
                ? t(
                    'The range is wider when your history is short or irregular, and further ahead. Typical distance from the pattern: {amount} a month. This is your own spending history extended, not a promise.',
                    { amount: money(data.spread) },
                  )
                : t(
                    'The range is wider when your history is short or irregular, and further ahead. Typical distance from the pattern: {amount} a month. This is your own income history extended, not a promise.',
                    { amount: money(data.spread) },
                  ),
            ]
              .filter(Boolean)
              .join(' ')}
          </p>
        </>
      )}
    </section>
  );
}

/** The name of a weekday, 0 for Monday, in the language of the page. */
const weekday = (i: number, width: 'long' | 'short' = 'long') =>
  new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(locale, { weekday: width, timeZone: 'UTC' });
const SPIKY: Record<string, string> = {
  spiky: t('Spiky: a few heavy days carry most of it, so single weeks are hard to call and the ranges are wide.'),
  mixed: t('A mix of a few heavy days and steady smaller ones.'),
  even: t('Even: spread over many days, so weeks are quite predictable.'),
};

/** The pattern inside the months: per week (with the weeks ahead), per day of the month (with your pace), per weekday. */
function Rhythm({ view, query, out }: { view: string; query: string; out: boolean }) {
  const { data, error } = useData<any>(`/rhythm?${query}`);
  if (!data) return <p className={error ? 'error' : 'muted'}>{error ?? t('Loading…')}</p>;
  if (data.days < 28) return <p className="muted">{t('This needs at least four weeks of transactions.')}</p>;
  const share = { percent: Math.round(data.spikiness.topDaysShare * 100) };
  const spiky = [
    SPIKY[data.spikiness.label],
    out
      ? t('The heaviest tenth of days holds {percent}% of your spending.', share)
      : t('The heaviest tenth of days holds {percent}% of your income.', share),
  ]
    .filter(Boolean)
    .join(' ');
  if (view === 'weeks') {
    const next = data.weekForecast[0];
    return (
      <>
        <div className="stats three">
          <div className="stat">
            <span>{t('Next week, from {date}', { date: day(next.start) })}</span>
            <b>{money0(next.expected)}</b>
            <small className="muted">
              {t('likely {low} to {high}', { low: money0(next.low), high: money0(next.high) })}
            </small>
          </div>
          <div className="stat">
            <span>{t('A usual week')}</span>
            <b>{money0(median(data.weeks.map((w: any) => w.amount)))}</b>
            <small className="muted">{t('middle of the last {n} weeks', { n: data.weeks.length })}</small>
          </div>
          <div className="stat">
            <span>{t('Pattern')}</span>
            <b>
              {data.spikiness.label === 'spiky' ? t('Spiky') : data.spikiness.label === 'even' ? t('Even') : t('Mixed')}
            </b>
            <small className="muted">{t('{percent}% on the heaviest tenth of days', share)}</small>
          </div>
        </div>
        <Band
          history={data.weeks.map((w: any) => ({ x: w.start, y: w.amount }))}
          forecast={data.weekForecast.map((w: any) => ({ x: w.start, y: w.expected, low: w.low, high: w.high }))}
          format={money0}
          label={(x) => t('Week of {date}', { date: day(x) })}
          tick={day}
          unit="weeks"
        />
        <p className="muted small">
          {spiky}{' '}
          {t(
            'The weeks ahead are built from what usually falls on those dates (rent on the 1st, a subscription on the 12th); the range is how far that rule was off in past weeks.',
          )}
        </p>
      </>
    );
  }
  if (view === 'month') {
    const p = data.pace,
      half = data.monthDays.find((d: any) => d.usualShare >= 0.5);
    return (
      <>
        {p ? (
          <div className="stats three">
            <div className="stat">
              <span>{t('This month so far')}</span>
              <b>{money0(p.spent)}</b>
              <small className="muted">
                {t('day {day}; by now you have usually done {percent}% of a month', {
                  day: p.day,
                  percent: Math.round(p.usualShare * 100),
                })}
              </small>
            </div>
            <div className="stat">
              <span>{t('At this pace, month end')}</span>
              <b>{money0(p.projected)}</b>
              <small className="muted">
                {t('likely {low} to {high}', { low: money0(p.low), high: money0(p.high) })}
              </small>
            </div>
            <div className="stat">
              <span>{t('Half of the month is gone by')}</span>
              <b>{t('day {day}', { day: half?.day ?? '–' })}</b>
              <small className="muted">{t('in a usual month')}</small>
            </div>
          </div>
        ) : (
          <p className="muted">
            {t('Too early in the month, or too little history, to say where this month is heading.')}
          </p>
        )}
        <Bars
          data={data.monthDays.map((d: any) => ({
            label: d.day % 5 === 0 || d.day === 1 ? String(d.day) : '',
            value: d.average,
            title: t('Day {day}: on average, {percent}% of the month done', {
              day: d.day,
              percent: Math.round(d.usualShare * 100),
            }),
          }))}
          format={money0}
        />
        <p className="muted small">
          {out
            ? t(
                'Average spending on each day of the month, over your complete months of the last year. The pace compares this month with how far along earlier months were on the same day, so a month that starts with rent is not mistaken for overspending.',
              )
            : t(
                'Average income on each day of the month, over your complete months of the last year. The pace compares this month with how far along earlier months were on the same day, so a month that starts with rent is not mistaken for overspending.',
              )}
        </p>
      </>
    );
  }
  const top = [...data.weekdays].sort((a: any, b: any) => b.average - a.average)[0];
  const about = {
    n: Math.round(data.days / 7),
    weekday: weekday(top.weekday),
    amount: money0(top.average),
    percent: Math.round(top.share * 100),
  };
  return (
    <>
      <Bars
        data={data.weekdays.map((w: any) => ({
          label: weekday(w.weekday, 'short'),
          value: w.average,
          title: t('{weekday}: usually {low} to {high}, {percent}% of the total', {
            weekday: weekday(w.weekday),
            low: money0(w.low),
            high: money0(w.high),
            percent: Math.round(w.share * 100),
          }),
        }))}
        format={money0}
      />
      <p className="muted small">
        {out
          ? t(
              'Average spending per weekday over the last {n} weeks. {weekday} is your heaviest day: {amount} on average, {percent}% of everything. Hover a bar for the usual range (the middle half of those days).',
              about,
            )
          : t(
              'Average income per weekday over the last {n} weeks. {weekday} is your heaviest day: {amount} on average, {percent}% of everything. Hover a bar for the usual range (the middle half of those days).',
              about,
            )}{' '}
        {spiky}
      </p>
    </>
  );
}
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};
