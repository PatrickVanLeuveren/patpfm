import { useState } from 'react';
import { api, money } from './api';
import { locale, t } from './i18n';

/**
 * An amount or a percentage from the preferences, changed where it is shown: the value with a
 * pencil, and on click a field to type the new one. Saved as a preference, so it is kept in the
 * list of changes.
 */
export function InlineMoney({
  prefKey,
  label,
  value,
  sign = '',
  kind = 'money',
  onSaved,
}: {
  prefKey: string;
  label: string;
  value: number;
  sign?: string;
  kind?: 'money' | 'percentage' | 'rate';
  onSaved: () => void;
}) {
  // A rate is a percentage with decimals, such as an interest rate; empty clears it.
  const rate = kind === 'rate',
    pct = kind === 'percentage' || rate;
  const shown = (v: number) => (pct ? `${typeof v === 'number' ? v.toLocaleString(locale) : v}%` : money(v));
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const open = () => {
    setText(pct ? String(value) : value ? (value / 100).toFixed(2).replace(/\.00$/, '') : '');
    setError('');
    setEditing(true);
  };
  const save = () => {
    const n = Number((text.trim() || '0').replace(',', '.').replace('%', ''));
    const v = rate ? (text.trim() ? Math.round(n * 100) / 100 : null) : pct ? Math.round(n) : Math.round(n * 100);
    if (v !== null && Number.isNaN(v))
      return setError(
        rate
          ? t('Type a percentage, for example 2.25')
          : pct
            ? t('Type a percentage, for example 10')
            : t('Type an amount, for example 250'),
      );
    if (v === value) return setEditing(false);
    setBusy(true);
    api('/preferences', { method: 'PATCH', body: { [prefKey]: v } })
      .then(() => {
        setEditing(false);
        onSaved();
      })
      .catch((e) => setError(e.message))
      .finally(() => setBusy(false));
  };
  if (!editing)
    return (
      <span className="inline-pref" data-inline-pref={prefKey}>
        {value || pct ? (
          <>
            {sign}
            {shown(value)}
          </>
        ) : (
          <span className="inline-none">{t('not set')}</span>
        )}
        <button
          className="inline-edit"
          onClick={open}
          aria-label={
            value || pct
              ? t('Change {what}, now {value}', { what: label.toLowerCase(), value: shown(value) })
              : t('Change {what}, not set', { what: label.toLowerCase() })
          }
          title={t('Change {what}', { what: label.toLowerCase() })}
        >
          {value || pct ? '✎' : t('Set one')}
        </button>
      </span>
    );
  return (
    <form
      className="inline-pref editing"
      data-inline-pref={prefKey}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <span className={`inline-field ${pct ? 'pct' : ''}`}>
        {!pct && <span aria-hidden="true">€</span>}
        <input
          autoFocus
          aria-label={pct ? t('{label} in percent', { label }) : t('{label} in euros', { label })}
          inputMode={pct && !rate ? 'numeric' : 'decimal'}
          value={text}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
        />
        {pct && <span aria-hidden="true">%</span>}
      </span>
      <button className="inline-save" disabled={busy}>
        {busy ? '…' : t('Save')}
      </button>
      <button type="button" className="inline-cancel" onClick={() => setEditing(false)} aria-label={t('Cancel')}>
        ×
      </button>
      {error && (
        <span className="inline-error" role="alert">
          {error}
        </span>
      )}
    </form>
  );
}
