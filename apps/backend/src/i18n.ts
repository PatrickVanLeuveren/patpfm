/**
 * What the app writes, in the user's language. The code holds the English text; `t` gives the Dutch
 * one from `nl/` when the running language is Dutch, and the English one when there is none.
 *
 *   t('Not found')
 *   t('You can take out {amount} at most', { amount: money(g.balance) })
 *
 * The text is the key: write it as a plain string (no `${…}`), with `{name}` where a value goes.
 * `test/language.test.ts` checks that every text has its Dutch one, with the same `{names}`.
 */
import { language, type Language } from './language.js';
import { NL } from './nl/index.js';

const fill = (text: string, vars?: Record<string, string | number>) =>
  vars ? text.replace(/\{(\w+)\}/g, (all, name: string) => (name in vars ? String(vars[name]) : all)) : text;

/** A text in a given language; for where the running language is not the reader's. */
export const translate = (lang: Language, text: string, vars?: Record<string, string | number>) =>
  fill(lang === 'nl' ? (NL[text] ?? text) : text, vars);

/** A text in the running language. */
export const t = (text: string, vars?: Record<string, string | number>) => translate(language(), text, vars);

/** One of two texts by a count: `plural(n, '{n} payment', '{n} payments')`; `{n}` is the count. */
export const plural = (n: number, one: string, many: string, vars?: Record<string, string | number>) =>
  t(n === 1 ? one : many, { n, ...vars });

/**
 * Marks a text that is translated later, where it is used: `t` at the top of a module would run
 * once, in English, before any user is known. Write `msg('Rent')` in the table and `t(row.label)`
 * where it is answered; the check finds the text by the mark.
 */
export const msg = (text: string) => text;
