import { useEffect, useState } from 'react';
import type { ExamplePerson, ExperienceChoice } from '@patpfm/api-contract';
import { api } from './api';
import { LANGUAGES, type Language, language, locale, switchLanguage, t } from './i18n';
import { useData } from './usedata';
import { EXPERIENCE_CHANGED } from './layout';
import { householdPhoto } from './art';
import { Measures } from './widgets';
import { Accounts } from './accounts';
import { CoverSettings } from './cover';
import { MODES, THEMES, changeLook, useLook } from './look';

const when = (s: string) =>
  new Date(s).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** One preference: the control that fits its kind. Saves when the value is complete. */
function Field({ f, save, rev }: { f: any; save: (v: unknown) => void; rev: number }) {
  if (f.kind === 'boolean')
    return (
      <button
        className={`switch ${f.value ? 'on' : ''}`}
        role="switch"
        aria-checked={f.value}
        aria-label={f.label}
        onClick={() => save(!f.value)}
      >
        <i />
      </button>
    );
  if (f.kind === 'choice')
    return (
      <select aria-label={f.label} value={f.value ?? ''} onChange={(e) => save(e.target.value)}>
        {Object.entries(f.options).map(([k, v]) => (
          <option key={k} value={k}>
            {v as string}
          </option>
        ))}
      </select>
    );
  const money = f.kind === 'money',
    rate = f.kind === 'rate';
  // A rate may have decimals and may be left empty.
  const parse = (s: string) =>
    money
      ? Math.round(Number(s.replace(',', '.')) * 100)
      : rate
        ? s.trim()
          ? Math.round(Number(s.replace(',', '.')) * 100) / 100
          : null
        : Number(s);
  return (
    <span className="unit-input">
      {money && <span>€</span>}
      <input
        key={`${f.value}:${rev}`}
        aria-label={f.label}
        inputMode={money || rate ? 'decimal' : 'numeric'}
        defaultValue={money ? (f.value / 100).toFixed(2) : (f.value ?? '')}
        placeholder={rate ? t('not set') : undefined}
        onBlur={(e) => {
          const v = parse(e.target.value);
          if (!(typeof v === 'number' && Number.isNaN(v)) && v !== f.value) save(v);
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      {(f.kind === 'percentage' || rate) && <span>%</span>}
      {f.kind === 'number' && f.unit && <span>{f.unit}</span>}
    </span>
  );
}

/** The colour theme, and light or dark. Applied at once; kept with the user. */
function LookCard() {
  const { look } = useLook();
  const [error, setError] = useState('');
  const change = (c: Parameters<typeof changeLook>[0]) =>
    changeLook(c)
      .then(() => setError(''))
      .catch((e) => setError(t('Shown here, but not saved: {error}', { error: e.message })));
  return (
    <section className="card" data-look>
      <h2>{t('Look')}</h2>
      <p className="muted small">
        {t(
          'Choose the colours you like. They are kept with your account, so the app looks the same on your other devices.',
        )}
      </p>
      <div className="themes" role="radiogroup" aria-label={t('Colour theme')}>
        {THEMES.map((th) => (
          <button
            key={th.key}
            role="radio"
            aria-checked={look.theme === th.key}
            className={`theme ${look.theme === th.key ? 'on' : ''}`}
            data-theme-key={th.key}
            onClick={() => change({ theme: th.key })}
          >
            <span
              className="theme-sample"
              style={{ background: `linear-gradient(135deg, ${th.sample[0]}, ${th.sample[1]})` }}
              aria-hidden="true"
            >
              <i />
              <i />
            </span>
            <b>
              {th.name}
              {look.theme === th.key && (
                <span className="theme-check" aria-hidden="true">
                  {' '}
                  ✓
                </span>
              )}
            </b>
            <span className="muted small">{th.hint}</span>
          </button>
        ))}
      </div>
      <div className="row between pref">
        <div>
          <b>{t('Light or dark')}</b>
          <div className="muted small">
            {t('The ☀️ / 🌙 button at the top switches between light and dark as well.')}
          </div>
        </div>
        <div className="seg" role="radiogroup" aria-label={t('Light or dark')}>
          {MODES.map(([k, name]) => (
            <button
              key={k}
              role="radio"
              aria-checked={look.mode === k}
              className={look.mode === k ? 'on' : ''}
              onClick={() => change({ mode: k })}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/** The language of the app. Kept with the user; the page loads again in the one chosen. */
/** How much of the app you see: one of four, from just the basics to everything. */
function ExperienceCard() {
  const { data, reload } = useData<ExperienceChoice>('/experience');
  const [error, setError] = useState('');
  // Chosen at the top of the screen meanwhile: this card follows.
  useEffect(() => {
    window.addEventListener(EXPERIENCE_CHANGED, reload);
    return () => window.removeEventListener(EXPERIENCE_CHANGED, reload);
  }, [reload]);
  if (!data) return null;
  const choose = (type: string) =>
    api('/experience', { method: 'PUT', body: { type } })
      .then(() => {
        setError('');
        // The menu, the screens and this card follow at once.
        window.dispatchEvent(new Event(EXPERIENCE_CHANGED));
      })
      .catch((e: Error) => setError(e.message));
  return (
    <section className="card" id="preferences-experience" data-experience-card>
      <h2>{t('How much you see')}</h2>
      <p className="muted small">
        {t(
          'From only what you can spend to every figure with how it is worked out. Change it whenever you like: nothing is lost, the app only shows more or less.',
        )}
      </p>
      <div className="levels" role="radiogroup" aria-label={t('How much you see')}>
        {data.types.map((g, i) => (
          <button
            key={g.key}
            role="radio"
            aria-checked={data.type === g.key}
            className={`level ${data.type === g.key ? 'on' : ''}`}
            onClick={() => choose(g.key)}
            data-level={g.key}
          >
            <span className="level-bars" aria-hidden="true">
              {data.types.map((_, n) => (
                <i key={n} className={n <= i ? 'on' : ''} />
              ))}
            </span>
            <b>{g.name}</b>
            <span className="muted small">{g.description}</span>
          </button>
        ))}
      </div>
      {data.personal ? (
        <p className="muted small">
          {t(
            'Your screens were arranged for you personally. When you choose here, you get the screens of that choice instead.',
          )}
        </p>
      ) : (
        data.chosenBy === 'app' && (
          <p className="muted small">
            {t('The app chose this for you from what you have. Choose another one if it does not fit.')}
          </p>
        )
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function LanguageCard() {
  const [error, setError] = useState('');
  const change = (code: Language) =>
    api('/language', { method: 'PUT', body: { language: code } })
      .then(() => switchLanguage(code))
      .catch((e: Error) => setError(e.message));
  return (
    <section className="card" data-language-card>
      <div className="row between pref">
        <div>
          <b>{t('Language')}</b>
          <div className="muted small">{t('The language of the app and of what it writes to you.')}</div>
        </div>
        <div className="seg" role="radiogroup" aria-label={t('Language')} data-language-choice>
          {LANGUAGES.map(([code, name]) => (
            <button
              key={code}
              role="radio"
              lang={code}
              aria-checked={language === code}
              className={language === code ? 'on' : ''}
              onClick={() => change(code)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/** Start again with the made-up data of an example household, or with nothing. */
function StartAgain() {
  const protos = useData<ExamplePerson[]>('/prototypes').data ?? [];
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const chosen = protos.find((p) => p.key === key);
  const run = (prototype: string | null, question: string) => {
    if (!confirm(question)) return;
    setBusy(true);
    setError('');
    api('/data/reset', { method: 'POST', body: { prototype } })
      .then(() => location.reload())
      .catch((e) => {
        setError(e.message);
        setBusy(false);
      });
  };
  return (
    <section className="card" data-start-again>
      <h2>{t('Start again')}</h2>
      <p className="muted small">
        {t(
          'Replace what is in the app by the made-up data of an example household, or remove your transactions. The people in the photos are made up too. Your preferences, rules, calculations and sign-in stay.',
        )}
      </p>
      <div className="households" role="radiogroup" aria-label={t('Example household')}>
        {protos.map((p) => {
          const photo = householdPhoto(p.key);
          return (
            <button
              key={p.key}
              type="button"
              role="radio"
              aria-checked={p.key === key}
              className={`household ${p.key === key ? 'on' : ''}`}
              data-household={p.key}
              disabled={busy}
              onClick={() => setKey(p.key === key ? '' : p.key)}
            >
              {photo && <img src={photo} alt="" width={512} height={512} loading="lazy" decoding="async" />}
              <b>{p.name}</b>
              <span>
                {p.age} · {p.home}
              </span>
            </button>
          );
        })}
      </div>
      {chosen && (
        <p className="small" data-household-summary>
          <b>{chosen.home}.</b> {chosen.summary}
        </p>
      )}
      <div className="row form-row">
        <button
          className="primary"
          disabled={!chosen || busy}
          onClick={() =>
            chosen &&
            run(
              key,
              t(
                'Replace your accounts, transactions, goals and budgets by the example "{name}"? This cannot be undone.',
                { name: chosen.name },
              ),
            )
          }
        >
          {busy ? t('Working…') : chosen ? t('Load “{name}”', { name: chosen.name }) : t('Choose an example above')}
        </button>
        <button
          disabled={busy}
          onClick={() =>
            run(
              null,
              t(
                'Remove all your transactions and what was worked out from them? Your accounts, goals and budgets stay. This cannot be undone.',
              ),
            )
          }
        >
          {t('Empty my transactions')}
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

export function Preferences() {
  const { data, reload } = useData<any>('/preferences');
  const [error, setError] = useState('');
  const [rev, setRev] = useState(0); // a refused value is put back
  if (!data) return <p className="muted">{t('Loading…')}</p>;
  const values = Object.fromEntries(data.fields.map((f: any) => [f.key, f.value]));
  const visible = data.fields.filter((f: any) => !f.when || f.when.in.includes(values[f.when.key]));
  const groups = [...new Set(visible.map((f: any) => f.group))] as string[];
  const save = (key: string, value: unknown) =>
    api('/preferences', { method: 'PATCH', body: { [key]: value } })
      .then(() => {
        setError('');
        reload();
      })
      .catch((e) => {
        setError(e.message);
        setRev((n) => n + 1);
      });
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t('Preferences')}</h1>
          <p className="muted">
            {t(
              'How the app should look at your money. Calculations can use these values, and every change is kept below.',
            )}
          </p>
        </div>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <Measures screen="preferences" onChange={reload} />
      <ExperienceCard />
      {groups.map((g) => (
        <section className="card" key={g} id={`preferences-${g.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>
          <h2>{g}</h2>
          {visible
            .filter((f: any) => f.group === g)
            .map((f: any) => (
              <div className="row between pref" key={f.key}>
                <div>
                  <b>{f.label}</b>
                  <div className="muted small">{f.hint}</div>
                </div>
                <Field f={f} rev={rev} save={(v) => save(f.key, v)} />
              </div>
            ))}
        </section>
      ))}
      <CoverSettings />
      <LookCard />
      <LanguageCard />
      <section className="card" data-shared-pref>
        <div className="row between pref">
          <div>
            <b>{t('Shared view')}</b>
            <div className="muted small">
              {t('Show a partner or housemate the accounts you choose, and see theirs: together, in one view.')}
            </div>
          </div>
          <a href="#shared">{t('Open Shared ›')}</a>
        </div>
      </section>
      <Accounts />
      <StartAgain />
      <section className="card">
        <h2>{t('Changes')}</h2>
        {!data.history.length ? (
          <p className="muted">
            {t(
              'Nothing changed yet. Changes you make here show up in this list, and a nudge rule on "You change a preference" can react to them.',
            )}
          </p>
        ) : (
          <table>
            <tbody>
              {data.history.map((h: any, i: number) => (
                <tr key={i}>
                  <td className="muted nowrap">{when(h.at)}</td>
                  <td>
                    <b>{h.label}</b>
                  </td>
                  <td>
                    <span className="muted">{h.from} → </span>
                    {h.to}
                  </td>
                  <td className="muted small right">{h.by === 'you' ? '' : t('by {who}', { who: h.by })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
