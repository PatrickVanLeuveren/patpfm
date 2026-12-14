/**
 * The user guide behind ? (apps/web/src/manual.md and manual-admin.md). Its page shows a small part
 * of Markdown (apps/web/src/guide.ts); anything else would show as stray marks, such as a literal
 * `###`. This checks that the guide uses only that part, that its links go to a chapter a reader
 * of that chapter can see, and that the page reads the text as it should.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { blocks, chapters, slugOf, spans, type Chapter } from '../../web/src/guide.ts';

const WEB = new URL('../../web/src/', import.meta.url);
const read = (file: string) => readFileSync(new URL(file, WEB), 'utf8');
const FILES = { 'manual.md': read('manual.md'), 'manual-admin.md': read('manual-admin.md') };
const ALL: Chapter[] = [...chapters(FILES['manual.md'], false), ...chapters(FILES['manual-admin.md'], true)];

/** Markdown the page does not show, line by line, with what to write instead. */
const NOT_SHOWN: [RegExp, string][] = [
  [/^#(?!#{1,2} \S)/, 'only ## (a chapter) and ### (a subheading) show as headings'],
  [/^\s*[*+] /, 'a list item starts with "- "'],
  [/^ +\d+\. /, 'a sub-item starts with "- ": numbered sub-steps do not show'],
  [/^\s*\|/, 'tables do not show'],
  [/^\s*(```|~~~)/, 'code blocks do not show; use `code` within a line'],
  [/^\s*([-*_])( *\1){2,}\s*$/, 'a rule (---) does not show'],
  [/^\t/, 'indent with spaces, not a tab'],
  [/^ +>|^>(?! \S)/, 'a tip starts with "> " at the start of the line'],
  [/!\[/, 'pictures do not show'],
  [/<\/?[a-z][a-z0-9-]*(\s[^>]*)?\/?>|<!--/i, 'HTML does not show'],
];
const ITEM = /^(- |\d+\. )/;
const SUB = /^( {2,})- /;

/** What in one guide file the page would not show as meant, as "file:line: why". */
function lineProblems(file: string, text: string): string[] {
  const out: string[] = [];
  const lines = text.split('\n');
  let started = false; // text above the first chapter is not shown
  let inList = false; // the line before is part of a list
  let inTip = false; // the line before is part of a tip
  let subIndent = -1; // how far the sub-items of the current item are indented
  lines.forEach((l, n) => {
    const at = `${file}:${n + 1}: `;
    if (l.startsWith('## ')) started = true;
    if (!started) return;
    for (const [re, why] of NOT_SHOWN) if (re.test(l)) out.push(at + why);
    if (!l.trim()) {
      inList = inTip = false;
      return;
    }
    const sub = SUB.exec(l);
    if (sub) {
      if (!inList) out.push(`${at}a sub-item follows its list item directly, without a blank line`);
      else if (subIndent >= 0 && sub[1].length > subIndent) out.push(`${at}only one level of sub-items shows`);
      if (subIndent < 0) subIndent = sub[1].length;
    } else if (ITEM.test(l)) {
      inList = true;
      inTip = false;
      subIndent = -1;
    } else if (l.startsWith('> ')) {
      if (inTip) out.push(`${at}a tip runs on without ">": write "> " only on its first line`);
      inTip = true;
      inList = false;
    } else if (/^#/.test(l)) inList = inTip = false;
    // Any other line carries on the paragraph, item or tip before it.
  });
  return out;
}

/** Every piece of text in a chapter, as the page shows it, with the chapter's title. */
function texts(c: Chapter): string[] {
  return blocks(c.body).flatMap((b) => ('items' in b ? b.items.flatMap((it) => [it.text, ...it.sub]) : [b.text]));
}

describe('the user guide', () => {
  test('uses only the Markdown its page shows', () => {
    const problems = Object.entries(FILES).flatMap(([file, text]) => lineProblems(file, text));
    assert.deepEqual(problems, []);
  });

  test('has no * or ` without its other half, and no link the page cannot show', () => {
    const problems = ALL.flatMap((c) =>
      texts(c).flatMap((t) =>
        spans(t)
          .filter((s) => s.kind === 'text' && /[*`]|\]\(|__/.test(s.text))
          .map((s) => `${c.title}: "${s.text.trim().slice(0, 70)}"`),
      ),
    );
    assert.deepEqual(problems, [], 'bold is **text**, italic *text*, code `text`, a link [text](#help/chapter)');
  });

  test('links go to a chapter that the reader of that chapter can see', () => {
    const user = new Set(ALL.filter((c) => !c.admin).map((c) => c.slug));
    const every = new Set(ALL.map((c) => c.slug));
    const problems = ALL.flatMap((c) =>
      texts(c).flatMap((t) =>
        spans(t).flatMap((s) => {
          if (s.kind !== 'link' || /^https:\/\//.test(s.href)) return [];
          const slug = /^#help\/([a-z0-9-]+)$/.exec(s.href)?.[1];
          if (!slug) return [`${c.title}: ${s.href} is not #help/<chapter> or https://`];
          if (!every.has(slug)) return [`${c.title}: ${s.href} is no chapter`];
          if (!c.admin && !user.has(slug)) return [`${c.title}: ${s.href} is an admin chapter`];
          return [];
        }),
      ),
    );
    assert.deepEqual(problems, []);
  });

  test("the app's own links into the guide go to a chapter", () => {
    const every = new Set(ALL.map((c) => c.slug));
    const problems = readdirSync(WEB)
      .filter((f) => /\.tsx?$/.test(f))
      .flatMap((f) => [...read(f).matchAll(/#help\/([a-z0-9-]+)/g)].map((m) => [f, m[1]]))
      .filter(([, slug]) => !every.has(slug))
      .map(([f, slug]) => `${f}: #help/${slug} is no chapter`);
    assert.deepEqual(problems, []);
  });

  test('every chapter has a title of its own', () => {
    const slugs = ALL.map((c) => c.slug);
    assert.ok(ALL.length > 10);
    assert.ok(slugs.every(Boolean));
    assert.deepEqual(
      slugs.filter((s, i) => slugs.indexOf(s) !== i),
      [],
    );
  });
});

describe('the guide page reads the text', () => {
  test('into chapters, leaving out what comes before the first', () => {
    const cs = chapters("Not shown\n## Bills that don't fit\nText\n## Two\n", false);
    assert.deepEqual(
      cs.map((c) => [c.title, c.slug, c.body]),
      [
        ["Bills that don't fit", 'bills-that-dont-fit', 'Text'],
        ['Two', 'two', ''],
      ],
    );
    assert.equal(slugOf('Questions and answers'), 'questions-and-answers');
  });

  test('with subheadings, and wrapped lines joined into one paragraph', () => {
    assert.deepEqual(blocks('### Your loans\nOne line\nwrapped on.\n\nNext.'), [
      { kind: 'h3', text: 'Your loans' },
      { kind: 'p', text: 'One line wrapped on.' },
      { kind: 'p', text: 'Next.' },
    ]);
  });

  test('with lists, steps, one level of sub-items and wrapped items', () => {
    assert.deepEqual(
      blocks('- **One**: starts\n  and carries on\n  - a sub-item\n    wrapped\n- Two\n\n1. Step\n2. Step'),
      [
        {
          kind: 'ul',
          items: [
            { text: '**One**: starts and carries on', sub: ['a sub-item wrapped'] },
            { text: 'Two', sub: [] },
          ],
        },
        {
          kind: 'ol',
          items: [
            { text: 'Step', sub: [] },
            { text: 'Step', sub: [] },
          ],
        },
      ],
    );
  });

  test('with tips that end at a blank line or a new block', () => {
    assert.deepEqual(blocks('> A tip\nthat wraps.\n- An item'), [
      { kind: 'tip', text: 'A tip that wraps.' },
      { kind: 'ul', items: [{ text: 'An item', sub: [] }] },
    ]);
  });

  test('with bold, italic, code and links within a line', () => {
    assert.deepEqual(spans('**Pay** opens *Scheduled* with `{{name}}`, see [Goals](#help/goals).'), [
      { kind: 'b', text: 'Pay' },
      { kind: 'text', text: ' opens ' },
      { kind: 'i', text: 'Scheduled' },
      { kind: 'text', text: ' with ' },
      { kind: 'code', text: '{{name}}' },
      { kind: 'text', text: ', see ' },
      { kind: 'link', text: 'Goals', href: '#help/goals' },
      { kind: 'text', text: '.' },
    ]);
    // A mark without its other half stays as it is, so the check above can find it.
    assert.deepEqual(spans('5 * 3 and `open'), [{ kind: 'text', text: '5 * 3 and `open' }]);
  });

  test('and finds what it would not show', () => {
    const text = [
      '## A chapter',
      '#### Too deep',
      '* star item',
      '- item',
      '    - sub',
      '      - sub of a sub',
      '',
      '  - lost sub-item',
      '> tip',
      '> tip again',
      '| a | b |',
      'Some <b>html</b>',
    ].join('\n');
    assert.deepEqual(
      lineProblems('x.md', text).map((p) => p.replace(/: .*/, '')),
      ['x.md:2', 'x.md:3', 'x.md:6', 'x.md:8', 'x.md:10', 'x.md:11', 'x.md:12'],
    );
  });
});
