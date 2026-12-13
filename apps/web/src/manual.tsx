import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import user from './manual.md?raw';
import admin from './manual-admin.md?raw';

/**
 * The user manual. The text lives in manual.md (and manual-admin.md for the admin side), so it
 * reads on GitHub as well; this page shows it with a table of contents and a search box.
 */

interface Chapter {
  title: string;
  slug: string;
  body: string;
  admin: boolean;
}
export const slugOf = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, '')
    .trim()
    .replace(/ +/g, '-');
const chapters = (text: string, isAdmin: boolean): Chapter[] =>
  text
    .split(/^## /m)
    .slice(1)
    .map((part) => {
      const [title, ...rest] = part.split('\n');
      return { title: title.trim(), slug: slugOf(title), body: rest.join('\n').trim(), admin: isAdmin };
    });

/** Bold, italic, code and links within a line. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/).map((t, i) => {
    if (t.startsWith('**')) return <b key={i}>{t.slice(2, -2)}</b>;
    if (t.startsWith('`')) return <code key={i}>{t.slice(1, -1)}</code>;
    if (t.startsWith('*') && t.length > 2) return <em key={i}>{t.slice(1, -1)}</em>;
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(t);
    return link ? (
      <a key={i} href={link[2]}>
        {link[1]}
      </a>
    ) : (
      <Fragment key={i}>{t}</Fragment>
    );
  });
}

/** The small part of Markdown the manual uses: paragraphs, lists (one level of nesting), numbered steps and tips. */
function Body({ text }: { text: string }) {
  const out: ReactNode[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    if (!l.trim()) {
      i++;
      continue;
    }
    const kind = /^- /.test(l) ? 'ul' : /^\d+\. /.test(l) ? 'ol' : l.startsWith('> ') ? 'tip' : 'p';
    if (kind === 'p') {
      out.push(<p key={i}>{inline(l)}</p>);
      i++;
      continue;
    }
    if (kind === 'tip') {
      out.push(
        <p key={i} className="manual-tip">
          {inline(l.slice(2))}
        </p>,
      );
      i++;
      continue;
    }
    const items: { text: string; sub: string[] }[] = [];
    for (; i < lines.length && (/^(- |\d+\. )/.test(lines[i]) || /^ {2,}- /.test(lines[i])); i++) {
      if (/^ /.test(lines[i])) items[items.length - 1]?.sub.push(lines[i].trim().slice(2));
      else items.push({ text: lines[i].replace(/^(- |\d+\. )/, ''), sub: [] });
    }
    const lis = items.map((it, k) => (
      <li key={k}>
        {inline(it.text)}
        {it.sub.length > 0 && (
          <ul>
            {it.sub.map((s, j) => (
              <li key={j}>{inline(s)}</li>
            ))}
          </ul>
        )}
      </li>
    ));
    out.push(kind === 'ul' ? <ul key={i}>{lis}</ul> : <ol key={i}>{lis}</ol>);
  }
  return <>{out}</>;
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
