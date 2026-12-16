import { Term } from './term';
import { useState } from 'react';
import { api } from './api';
import { t } from './i18n';
import { useData } from './usedata';

/**
 * When the financial month starts, in a sentence, with the setting itself behind "Change": the
 * same three preferences as on the Preferences page, changed where the period is shown.
 */
export function MonthStart({ onSaved }: { onSaved?: () => void }) {
  const fin = useData<any>('/financial-months?months=1');
  const prefs = useData<any>('/preferences');
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [rev, setRev] = useState(0); // a refused day is put back
  const f = fin.data;
  if (!f) return null;
  const field = (key: string) => prefs.data?.fields.find((x: any) => x.key === key);
  const mode = field('financialMonth'),
    dayF = field('financialMonthDay'),
    shift = field('financialMonthShift');
  const save = (key: string, value: unknown) =>
    api('/preferences', { method: 'PATCH', body: { [key]: value } })
      .then(() => {
        setError('');
        fin.reload();
        prefs.reload();
        onSaved?.();
      })
      .catch((e) => {
        setError(e.message);
        setRev((n) => n + 1);
      });
  const text =
    f.fallback ??
    (f.effectiveMode === 'income'
      ? t('Your financial month runs from income to income.')
      : f.effectiveMode === 'calendar'
        ? t('Your month is the calendar month.')
        : f.shift
          ? t('Your financial month starts on day {day}, or the banking day before it.', { day: f.day })
          : t('Your financial month starts on day {day}.', { day: f.day }));
  const withDay = mode && ['fixed_day', 'income'].includes(mode.value);
  return (
    <div className="month-start" data-month-start>
      <p className="small fin-note">
        <span className="month-start-text">{text}</span> <Term id="financial-month" />{' '}
        <button className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? t('Done') : t('Change')}
        </button>
      </p>
      {open && mode && (
        <div className="month-start-panel">
          <label>
            <span>{t('My month starts')}</span>
            <select value={mode.value} onChange={(e) => save('financialMonth', e.target.value)}>
              {Object.entries(mode.options).map(([k, v]) => (
                <option key={k} value={k}>
                  {v as string}
                </option>
              ))}
            </select>
          </label>
          {withDay && dayF && (
            <label>
              <span>{mode.value === 'income' ? t('Day, when it cannot follow my income') : t('Day of the month')}</span>
              <input
                key={`${dayF.value}:${rev}`}
                inputMode="numeric"
                defaultValue={dayF.value}
                aria-describedby="month-start-day"
                onBlur={(e) => {
                  const v = Number(e.target.value);
                  if (e.target.value.trim() && !Number.isNaN(v) && v !== dayF.value) save('financialMonthDay', v);
                }}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
              <span id="month-start-day" className="hint">
                {t('1 to 28')}
              </span>
            </label>
          )}
          {withDay && shift && (
            <label className="month-start-shift">
              <span>{t('Start on the banking day before a weekend or bank holiday')}</span>
              <button
                className={`switch mini ${shift.value ? 'on' : ''}`}
                role="switch"
                aria-checked={shift.value}
                aria-label={t('Follow banking days')}
                onClick={() => save('financialMonthShift', !shift.value)}
              >
                <i />
              </button>
            </label>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
