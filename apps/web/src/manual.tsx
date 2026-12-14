import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { blocks, chapters, spans } from './guide';
import user from './manual.md?raw';
import admin from './manual-admin.md?raw';

/**
 * The user manual. The text lives in manual.md (and manual-admin.md for the admin side), so it
 * reads on GitHub as well; this page shows it with a table of contents and a search box. How the
 * text is read, and the part of Markdown it may use, is in guide.ts.
 */

/** A line of text with its bold, italic, code and links. */
function inline(text: string): ReactNode[] {
  return spans(text).map((s, i) =>
    s.kind === 'b' ? (
      <b key={i}>{s.text}</b>
    ) : s.kind === 'i' ? (
      <em key={i}>{s.text}</em>
    ) : s.kind === 'code' ? (
      <code key={i}>{s.text}</code>
    ) : s.kind === 'link' ? (
      <a key={i} href={s.href}>
        {s.text}
      </a>
    ) : (
      <Fragment key={i}>{s.text}</Fragment>
    ),
  );
}

/** A chapter's text: subheadings, paragraphs, tips, lists and numbered steps. */
function Body({ text }: { text: string }) {
  return (
    <>
      {blocks(text).map((b, k) => {
        if (b.kind === 'h3') return <h3 key={k}>{inline(b.text)}</h3>;
        if (b.kind === 'p') return <p key={k}>{inline(b.text)}</p>;
        if (b.kind === 'tip')
          return (
            <p key={k} className="manual-tip">
              {inline(b.text)}
            </p>
          );
        const lis = b.items.map((it, j) => (
          <li key={j}>
            {inline(it.text)}
            {it.sub.length > 0 && (
              <ul>
                {it.sub.map((s, n) => (
                  <li key={n}>{inline(s)}</li>
                ))}
              </ul>
            )}
          </li>
        ));
        return b.kind === 'ul' ? <ul key={k}>{lis}</ul> : <ol key={k}>{lis}</ol>;
      })}
    </>
  );
}

export function Manual({ sub, admin: showAdmin }: { sub?: string; admin: boolean }) {
  const all = useMemo(() => [...chapters(user, false), ...(showAdmin ? chapters(admin, true) : [])], [showAdmin]);
  const [q, setQ] = useState('');
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = words.length
    ? all.filter((c) => words.every((w) => `${c.title} ${c.body}`.toLowerCase().includes(w)))
    : all;
  // A link to a chapter (#help/goals) scrolls to it.
  useEffect(() => {
    if (sub) document.getElementById(`m-${sub}`)?.scrollIntoView({ block: 'start' });
    else window.scrollTo(0, 0);
  }, [sub]);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Manual</h1>
          <p className="muted">How the app works, page by page. Search for a word, or pick a chapter.</p>
        </div>
        <button className="no-print" onClick={() => window.print()}>
          Print
        </button>
      </div>
      <div className="manual" data-manual>
        <aside className="card manual-toc no-print">
          <input
            type="search"
            aria-label="Search the manual"
            placeholder="Search the manual"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <nav aria-label="Chapters">
            {shown.map((c, i) => (
              <Fragment key={c.slug}>
                {c.admin && !shown[i - 1]?.admin && <span className="manual-part">Admin</span>}
                <a href={`#help/${c.slug}`} className={`${sub === c.slug ? 'on' : ''} ${c.admin ? 'adm' : ''}`}>
                  {c.title}
                </a>
              </Fragment>
            ))}
          </nav>
          {words.length > 0 && (
            <p className="muted small" role="status">
              {shown.length ? `${shown.length} of ${all.length} chapters` : 'Nothing found. Try another word.'}
            </p>
          )}
        </aside>
        <div className="manual-text">
          {shown.map((c) => (
            <section
              className={`card ${c.admin ? 'manual-admin' : ''}`}
              key={c.slug}
              id={`m-${c.slug}`}
              data-chapter={c.slug}
            >
              <h2>
                {c.title}
                {c.admin && <span className="admin-badge">Admin</span>}
              </h2>
              <Body text={c.body} />
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
