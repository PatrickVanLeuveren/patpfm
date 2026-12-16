/**
 * Finds the texts in the code of the app: the ones that go through `t`, `rich` and `plural` (their
 * English text is the key of the Dutch one), and the ones on a screen that do not, which would show
 * in English to a Dutch reader. `language.test.ts` uses it; run it by hand to see what a file still
 * needs:
 *
 *   node apps/backend/test/texts.mjs apps/web/src/goals.tsx apps/web/src/pots.tsx
 *   node apps/backend/test/texts.mjs --nl apps/web/src/nl/common.ts --nl apps/web/src/nl/pots.ts apps/web/src/pots.tsx
 *
 * It lists `missing` (with `--nl`: a text without a Dutch one in those files), `bare` (text on the screen outside `t`: has to be solved), `dynamic` (a text built with
 * `${…}` inside `t`, which can never be found in Dutch: use `{name}`) and `suspect` (a string that
 * reads like a sentence somewhere else in the code: look whether a user sees it).
 */
/* global URL, process, console */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// The TypeScript of the repository root: it has the parser, the one of the backend only compiles.
const ts = createRequire(new URL('../../../package.json', import.meta.url))('typescript');

/** The functions whose arguments are texts, and which arguments. */
const TEXT_ARGS = { t: [0], msg: [0], rich: [0], plural: [1, 2], translate: [1] };
/** Attributes whose value a user reads. */
const READ = new Set(['title', 'placeholder', 'aria-label', 'alt', 'label', 'hint', 'legend', 'caption', 'summary']);
const WORD = /\p{L}{2,}/u;
const SENTENCE = /^[A-Z][a-z']+ [a-z]|\p{L}{2,} \p{L}{2,} \p{L}{2,}/u;
const SQL = /^\s*(SELECT|INSERT|UPDATE|DELETE|WITH|CREATE|ALTER)\b/;

/**
 * @param {string} file
 * @param {string} [source]
 */
export function scan(file, source = readFileSync(file, 'utf8')) {
  const kind = file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
  /** @type {Record<'keys' | 'bare' | 'dynamic' | 'suspect', { text: string; line: number }[]>} */
  const found = { keys: [], bare: [], dynamic: [], suspect: [] };
  const seen = new Set();
  const line = (n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const add = (list, n, text) => list.push({ text: text.replace(/\s+/g, ' ').trim(), line: line(n) });
  const literal = (n) => ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n);
  const fixed = (n) => [n.head, ...n.templateSpans.map((s) => s.literal)].map((p) => p.text);
  const operator = (n) => n.operatorToken.getText(sf);

  /** The texts an argument of `t` can be: a literal, or one of the literals a choice is made from. */
  const key = (n) => {
    seen.add(n);
    if (literal(n)) found.keys.push({ text: n.text, line: line(n) });
    else if (ts.isTemplateExpression(n)) add(found.dynamic, n, n.getText(sf));
    else if (ts.isParenthesizedExpression(n)) key(n.expression);
    else if (ts.isConditionalExpression(n)) [n.whenTrue, n.whenFalse].forEach(key);
    else if (ts.isBinaryExpression(n) && ['||', '??'].includes(operator(n))) [n.left, n.right].forEach(key);
  };
  /** Text that reaches the screen from an expression in JSX without going through `t`. */
  const shown = (n) => {
    if (literal(n)) {
      seen.add(n);
      if (WORD.test(n.text)) add(found.bare, n, n.text);
    } else if (ts.isTemplateExpression(n)) {
      seen.add(n);
      if (WORD.test(fixed(n).join(' '))) add(found.bare, n, n.getText(sf));
      n.templateSpans.forEach((s) => shown(s.expression));
    } else if (ts.isParenthesizedExpression(n)) shown(n.expression);
    else if (ts.isConditionalExpression(n)) [n.whenTrue, n.whenFalse].forEach(shown);
    else if (ts.isBinaryExpression(n) && ['&&', '||', '??', '+'].includes(operator(n)))
      [n.left, n.right].forEach(shown);
  };

  const visit = (n) => {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isTypeNode(n)) return;
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && Object.hasOwn(TEXT_ARGS, n.expression.text))
      for (const i of TEXT_ARGS[n.expression.text]) if (n.arguments[i]) key(n.arguments[i]);
    if (ts.isJsxText(n) && WORD.test(n.text)) add(found.bare, n, n.text);
    if (ts.isJsxExpression(n) && n.expression && (ts.isJsxElement(n.parent) || ts.isJsxFragment(n.parent)))
      shown(n.expression);
    if (ts.isJsxAttribute(n) && n.initializer) {
      const read = READ.has(n.name.getText(sf));
      if (ts.isStringLiteral(n.initializer)) {
        // A class, a key or a link is not read by a user: nothing in it is a text.
        seen.add(n.initializer);
        if (read && WORD.test(n.initializer.text)) add(found.bare, n, n.initializer.text);
      } else if (read && ts.isJsxExpression(n.initializer) && n.initializer.expression) shown(n.initializer.expression);
    }
    if ((literal(n) || ts.isTemplateExpression(n)) && !seen.has(n)) {
      const text = literal(n) ? n.text : fixed(n).join(' … ');
      if (SENTENCE.test(text) && !SQL.test(text)) add(found.suspect, n, text);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

/** The `{names}` and `<tags>` of a text: a Dutch text has to have the same ones. */
export const marks = (text) => [...text.matchAll(/\{(\w+)\}|<(\w+)>/g)].map((m) => m[0]).sort();

if (import.meta.url === `file://${process.argv[1]}`) {
  // `--nl <file>` (may be given more than once): also check the texts against these Dutch ones.
  const args = process.argv.slice(2);
  /** @type {Record<string, string> | null} */
  let nl = null;
  const list = [];
  for (let i = 0; i < args.length; i++)
    if (args[i] === '--nl') {
      const part = await import(new URL(args[++i], `file://${process.cwd()}/`).href);
      nl = Object.assign(nl ?? {}, ...Object.values(part));
    } else list.push(args[i]);
  let problems = 0;
  if (nl)
    for (const [en, dutch] of Object.entries(nl))
      if (marks(en).join() !== marks(dutch).join()) {
        console.log(`marks  the Dutch text has other {names} or <tags>: ${en} → ${dutch}`);
        problems++;
      }
  for (const file of list) {
    const r = scan(file);
    const missing = nl ? r.keys.filter((k) => !Object.hasOwn(nl, k.text)) : [];
    for (const x of missing) console.log(`${file}:${x.line}  missing  no Dutch text: ${x.text.slice(0, 110)}`);
    for (const kind of ['bare', 'dynamic', 'suspect'])
      for (const x of r[kind]) console.log(`${file}:${x.line}  ${kind}  ${x.text.slice(0, 110)}`);
    problems += r.bare.length + r.dynamic.length + missing.length;
    console.log(
      `${file}: ${r.keys.length} texts through t, ${missing.length} missing, ${r.bare.length} bare, ${r.dynamic.length} dynamic, ${r.suspect.length} suspect`,
    );
  }
  process.exit(problems ? 1 : 0);
}
