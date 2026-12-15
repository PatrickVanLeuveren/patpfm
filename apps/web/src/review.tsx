import { useEffect, useMemo, useState } from 'react';
import type { ReviewAnswer } from '@patpfm/api-contract';
import { dayLong, money, money0, month } from './api';
import { Bars, Ranked } from './charts';
import { rich, t } from './i18n';
import { useData } from './usedata';

const W = 1080,
  H = 1350;

/** The text as lines of at most `width`, with the font the pen has now. */
function wrap(pen: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const longer = line ? `${line} ${word}` : word;
    if (line && pen.measureText(longer).width > width) {
      lines.push(line);
      line = word;
    } else line = longer;
  }
  return line ? [...lines, line] : lines;
}

/**
 * The picture to share: the period and what stood out, in shares and names. No amounts, no account,
 * no name: what someone shows of their money is theirs to decide, and this starts from nothing.
 */
function picture(title: string, lines: string[]): string {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const pen = canvas.getContext('2d');
  if (!pen) return '';
  const sky = pen.createLinearGradient(0, 0, W, H);
  sky.addColorStop(0, '#6d4aff');
  sky.addColorStop(0.55, '#b45cf0');
  sky.addColorStop(1, '#ff7aa8');
  pen.fillStyle = sky;
  pen.fillRect(0, 0, W, H);
  pen.fillStyle = 'rgba(255,255,255,0.12)';
  pen.beginPath();
  pen.arc(W - 120, 160, 260, 0, Math.PI * 2);
  pen.fill();
  pen.beginPath();
  pen.arc(80, H - 60, 200, 0, Math.PI * 2);
  pen.fill();
  const font = (px: number, weight = 700) => `${weight} ${px}px "Plus Jakarta Sans Variable", system-ui, sans-serif`;
  pen.fillStyle = '#fff';
  pen.textBaseline = 'top';
  pen.font = font(44, 600);
  pen.fillText(t('My money in'), 90, 110);
  pen.font = font(104, 800);
  let y = 170;
  for (const l of wrap(pen, title, W - 180)) {
    pen.fillText(l, 90, y);
    y += 116;
  }
  y += 40;
  pen.font = font(50, 600);
  // Each line on a soft plate of its own; as many as fit above the mark.
  for (const text of lines) {
    const rows = wrap(pen, text, W - 260);
    const height = rows.length * 64 + 44;
    if (y + height > H - 170) break;
    pen.fillStyle = 'rgba(255,255,255,0.16)';
    pen.beginPath();
    pen.roundRect(90, y, W - 180, height, 28);
    pen.fill();
    pen.fillStyle = '#fff';
    rows.forEach((r, k) => pen.fillText(r, 130, y + 24 + k * 64));
    y += height + 24;
  }
  pen.font = font(48, 800);
  pen.fillStyle = '#fff';
  pen.fillText('pfm.', 90, H - 130);
  return canvas.toDataURL('image/png');
}

/** The picture with the buttons to share it or keep it. */
function Share({ title, lines }: { title: string; lines: string[] }) {
  const [image, setImage] = useState('');
  const [said, setSaid] = useState('');
  useEffect(() => {
    // The app's font has to be there before the picture is drawn with it.
    let gone = false;
    document.fonts.ready.then(() => !gone && setImage(picture(title, lines)));
    return () => {
      gone = true;
    };
  }, [title, lines]);
  const name = `my-money-${title.toLowerCase().replace(/\s+/g, '-')}.png`;
  const share = async () => {
    const file = new File([await (await fetch(image)).blob()], name, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: t('My money in {period}', { period: title }) }).catch(() => {});
    } else setSaid(t('This browser cannot share a picture: save it and share it from there.'));
  };
  if (!image) return null;
  return (
    <section className="card" data-review-share>
      <h2>{t('To share')}</h2>
      <p className="muted small">
        {t(
          'A picture of what stood out, in shares and names. No amounts and nothing that says who you are: what you show of your money is yours to decide.',
        )}
      </p>
      <img
        className="review-picture"
        src={image}
        alt={t('My money in {period}: {lines}', { period: title, lines: lines.join('. ') })}
      />
      <div className="row">
        <button className="primary" onClick={share}>
          {t('Share')}
        </button>
        <a className="button" href={image} download={name}>
          {t('Save the picture')}
        </a>
      </div>
      {said && <p className="muted small">{said}</p>}
    </section>
  );
}

/** A link to the review, on Insights. */
export function ReviewCard() {
  return (
    <section className="card" data-review-card>
      <h2>{t('Your month and your year')}</h2>
      <p className="muted small">
        {t(
          'What came in, what went out, where it went and what stood out, for a month or a whole year. With a picture to share, without amounts.',
        )}
      </p>
      <a className="button" href="#review">
        {t('Open the review ›')}
      </a>
    </section>
  );
}

/** The review of a month or a year: the figures, what stood out, where it went, and the picture to share. */
export function ReviewPage({ period }: { period?: string }) {
  const { data, error } = useData<ReviewAnswer>(period ? `/review?period=${period}` : '/review');
  const lines = useMemo(() => data?.share ?? [], [data]);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">{t('Loading…')}</p>;
  const p = data.period;
  const biggest = data.biggest;
  const months = data.periods.filter((x) => x.kind === 'month');
  const years = data.periods.filter((x) => x.kind === 'year');
  return (
    <div className="trip-page" data-review={p.id}>
      <p>
        <a href="#insights">{t('‹ Insights')}</a>
      </p>
      <section className="card">
        <h1>{p.label}</h1>
        <div className="row">
          <select
            aria-label={t('Period')}
            value={p.id}
            onChange={(e) => {
              location.hash = `review/${e.target.value}`;
            }}
          >
            {!data.periods.some((x) => x.id === p.id) && <option value={p.id}>{p.label}</option>}
            <optgroup label={t('A year')}>
              {years.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </optgroup>
            <optgroup label={t('A month')}>
              {months.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </optgroup>
          </select>
          {!p.complete && <span className="tag">{t('so far, up to {day}', { day: dayLong(p.to) })}</span>}
        </div>
        {data.payments === 0 && data.income === 0 ? (
          <p className="muted">{t('Nothing came in or went out in this period.')}</p>
        ) : (
          <div className="stats three">
            <div className="stat">
              <span>{t('Came in')}</span>
              <b>{money0(data.income)}</b>
            </div>
            <div className="stat">
              <span>{t('Went out')}</span>
              <b>{money0(data.spent)}</b>
              {data.previous?.changePct != null && (
                <small className="muted">
                  {t(data.previous.changePct > 0 ? '{pct}% more than {period}' : '{pct}% less than {period}', {
                    pct: Math.abs(data.previous.changePct),
                    period: data.previous.label,
                  })}
                </small>
              )}
            </div>
            <div className="stat">
              <span>{data.kept >= 0 ? t('You kept') : t('Short')}</span>
              <b>{money0(Math.abs(data.kept))}</b>
              {data.keptPct != null && data.kept >= 0 && (
                <small className="muted">{t('{pct}% of what came in', { pct: data.keptPct })}</small>
              )}
            </div>
          </div>
        )}
      </section>
      {data.highlights.length > 0 && (
        <section className="card" data-review-highlights>
          <h2>{t('What stood out')}</h2>
          <ul className="review-lines">
            {data.highlights.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        </section>
      )}
      {data.months.length > 1 && (
        <section className="card">
          <h2>{t('Month by month')}</h2>
          <Bars
            data={data.months.map((m) => ({ label: month(m.month), value: m.spent }))}
            format={money0}
            height={180}
            partialLast={!p.complete}
          />
        </section>
      )}
      {data.categories.length > 0 && (
        <div className="grid2">
          <section className="card">
            <h2>{t('Where it went')}</h2>
            <Ranked
              rows={data.categories.map((c) => ({
                id: c.name,
                name: `${c.icon} ${c.name}`,
                value: c.amount,
                note: <span className="muted">{c.sharePct}%</span>,
              }))}
              format={money0}
            />
          </section>
          <section className="card">
            <h2>{t('Where you paid most')}</h2>
            <Ranked
              rows={data.merchants.map((m) => ({
                id: m.name,
                name: m.name,
                value: m.amount,
                note: <span className="muted">{m.count}×</span>,
              }))}
              format={money0}
            />
            {biggest && (
              <p className="muted small">
                {rich('Largest payment: <a>{amount} to {name}</a> on {day}.', {
                  a: (text) => <a href={`#transactions/${biggest.id}`}>{text}</a>,
                  amount: money(biggest.amount),
                  name: biggest.name,
                  day: dayLong(biggest.day),
                })}
              </p>
            )}
            {data.trips.map((trip) => (
              <p key={trip.id} className="small">
                <a href={`#trips/${trip.id}`}>
                  ✈️ {trip.name}: {money0(trip.total)} ›
                </a>
              </p>
            ))}
          </section>
        </div>
      )}
      {lines.length > 0 && <Share title={p.label} lines={lines} />}
    </div>
  );
}
