import { Fragment, type ReactNode } from 'react';

/**
 * The app in the user's language. The code holds the English text; `t` gives the Dutch one from
 * `nl/` when the app is set to Dutch, and the English one when there is none.
 *
 *   t('Cancel')
 *   t('{n} of {total} saved', { n: money(g.balance), total: money(g.target) })
 *   rich('Change it under <a>Nudges</a>, or keep <b>{amount}</b>.', {
 *     a: (text) => <a href="#nudges">{text}</a>,
 *     b: (text) => <b>{text}</b>,
 *     amount: money(1000),
 *   })
 *
 * The text is the key: write it as a plain string (no `${…}`), with `{name}` where a value goes.
 * The language is fixed while the page is open (changing it loads the page again), and the Dutch
 * texts are loaded before the app itself, so `t` can be used anywhere, also outside a component.
 * `apps/backend/test/language.test.ts` checks that every text has its Dutch one.
 */
export const LANGUAGES = [
  ['en', 'English'],
  ['nl', 'Nederlands'],
] as const;
export type Language = (typeof LANGUAGES)[number][0];

const KEY = 'language';
const isLanguage = (v: unknown): v is Language => LANGUAGES.some(([key]) => key === v);
function stored(): Language {
  try {
    const v = localStorage.getItem(KEY);
    if (isLanguage(v)) return v;
  } catch {
    /* not readable: English */
  }
  return 'en';
}

/** The language of this page, from what this device remembered. */
export const language: Language = stored();
/** How dates and numbers are written in it. */
export const locale = language === 'nl' ? 'nl-NL' : 'en-GB';

let texts: Record<string, string> = {};
/** Loads the Dutch texts when the app is in Dutch; the app starts after it. */
export async function loadTexts() {
  if (language === 'nl') texts = (await import('./nl')).NL;
  document.documentElement.lang = language;
}

type Vars = Record<string, string | number>;
const fill = (text: string, vars?: Vars) =>
  vars ? text.replace(/\{(\w+)\}/g, (all, name: string) => (name in vars ? String(vars[name]) : all)) : text;

/** A text in the language of the page. */
export const t = (text: string, vars?: Vars) => fill(texts[text] ?? text, vars);

/** One of two texts by a count: `plural(n, '{n} goal', '{n} goals')`; `{n}` is the count. */
export const plural = (n: number, one: string, many: string, vars?: Vars) => t(n === 1 ? one : many, { n, ...vars });

type Part = ReactNode | ((text: ReactNode) => ReactNode);
/**
 * A text with markup in it: `<name>…</name>` is drawn by the function of that name, `{name}` is
 * replaced by the value of that name, which may be an element. Tags do not nest.
 */
export function rich(text: string, parts: Record<string, Part> = {}): ReactNode {
  const draw = (s: string, key: string): ReactNode[] => {
    const out: ReactNode[] = [];
    const re = /\{(\w+)\}|<(\w+)>([\s\S]*?)<\/\2>/g;
    let at = 0;
    for (let m = re.exec(s); m; m = re.exec(s)) {
      if (m.index > at) out.push(s.slice(at, m.index));
      const name = (m[1] ?? m[2])!;
      const part = parts[name];
      const k = `${key}${m.index}`;
      if (m[1]) out.push(part === undefined || typeof part === 'function' ? m[0] : <Fragment key={k}>{part}</Fragment>);
      else {
        const inner = draw(m[3]!, `${k}.`);
        out.push(<Fragment key={k}>{typeof part === 'function' ? part(inner) : inner}</Fragment>);
      }
      at = m.index + m[0].length;
    }
    if (at < s.length) out.push(s.slice(at));
    return out;
  };
  return draw(texts[text] ?? text, '');
}

/** Remembers the language on this device and loads the page again in it. */
export function switchLanguage(next: Language) {
  if (next === language) return;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    return; // nowhere to remember it: the page would come back in the same language
  }
  location.reload();
}
/** What the server has for this user wins over what this device remembered. */
export const adoptLanguage = (v: unknown) => {
  if (isLanguage(v)) switchLanguage(v);
};
