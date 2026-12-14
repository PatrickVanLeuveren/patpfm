/**
 * The user guide as its page reads it: manual.md (and manual-admin.md for the admin side) cut into
 * chapters at `## `, a chapter into blocks, and a line of text into bold, italic, code and links.
 * The page (manual.tsx) shows what this gives; apps/backend/test/guide.test.ts checks that the
 * guide's text uses nothing else, and that its links go to a chapter. No React here, so the test
 * can load it.
 */

export interface Chapter {
  title: string;
  slug: string;
  body: string;
  admin: boolean;
}

/** The part of a chapter's link after `#help/`. */
export const slugOf = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, '')
    .trim()
    .replace(/ +/g, '-');

/** The chapters of a guide file. Text above its first `## ` is not shown. */
export const chapters = (text: string, admin: boolean): Chapter[] =>
  text
    .split(/^## /m)
    .slice(1)
    .map((part) => {
      const [title, ...rest] = part.split('\n');
      return { title: title.trim(), slug: slugOf(title), body: rest.join('\n').trim(), admin };
    });

export interface Item {
  text: string;
  sub: string[];
}
/** A part of a chapter: a subheading, a paragraph, a tip, or a list (`ul`) or numbered steps (`ol`). */
export type Block =
  | { kind: 'h3'; text: string }
  | { kind: 'p'; text: string }
  | { kind: 'tip'; text: string }
  | { kind: 'ul' | 'ol'; items: Item[] };

/** A line that starts something new: a subheading, a list item, a step, a tip or a sub-item. */
const STARTS = /^(### |- |\d+\. |> | {2,}- )/;

/**
 * The lines from `i` on that carry on the text before them, as in Markdown: a sentence may be
 * wrapped over several lines, and only a blank line or a new block ends it.
 */
function wrapped(lines: string[], i: number): string[] {
  const more: string[] = [];
  while (i + more.length < lines.length && lines[i + more.length].trim() && !STARTS.test(lines[i + more.length]))
    more.push(lines[i + more.length].trim());
  return more;
}

/**
 * The small part of Markdown the guide uses: paragraphs, `###` subheadings, `- ` lists with one
 * level of sub-items (indented `- `), numbered steps and `> ` tips. A line that starts none of
 * these carries on the one before it.
 */
export function blocks(body: string): Block[] {
  const out: Block[] = [];
  const lines = body.split('\n');
  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    if (!l.trim()) {
      i++;
      continue;
    }
    if (l.startsWith('### ')) {
      out.push({ kind: 'h3', text: l.slice(4).trim() });
      i++;
      continue;
    }
    const kind = /^- /.test(l) ? 'ul' : /^\d+\. /.test(l) ? 'ol' : l.startsWith('> ') ? 'tip' : 'p';
    if (kind === 'p' || kind === 'tip') {
      const more = wrapped(lines, i + 1);
      out.push({ kind, text: [kind === 'tip' ? l.slice(2) : l, ...more].join(' ') });
      i += 1 + more.length;
      continue;
    }
    const items: Item[] = [];
    while (i < lines.length && STARTS.test(lines[i]) && !/^(### |> )/.test(lines[i])) {
      const more = wrapped(lines, i + 1);
      const text = [lines[i].trim().replace(/^(- |\d+\. )/, ''), ...more].join(' ');
      if (/^ /.test(lines[i])) items[items.length - 1]?.sub.push(text);
      else items.push({ text, sub: [] });
      i += 1 + more.length;
    }
    out.push({ kind, items });
  }
  return out;
}

export type Span = { kind: 'text' | 'b' | 'i' | 'code'; text: string } | { kind: 'link'; text: string; href: string };

/**
 * Bold, italic, code and links within a line of text; the rest is plain text. A mark without its
 * other half (a lone `*` or `` ` ``) stays in the text as it is.
 */
export function spans(text: string): Span[] {
  // With the marks in a group, split gives the text at the even places and a marked part at the odd ones.
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/).flatMap((t, i): Span[] => {
    if (i % 2 === 0) return t ? [{ kind: 'text', text: t }] : [];
    if (t.startsWith('**')) return [{ kind: 'b', text: t.slice(2, -2) }];
    if (t.startsWith('`')) return [{ kind: 'code', text: t.slice(1, -1) }];
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(t);
    if (link) return [{ kind: 'link', text: link[1], href: link[2] }];
    return [{ kind: 'i', text: t.slice(1, -1) }];
  });
}
