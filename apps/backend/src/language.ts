/**
 * The language of the user a piece of work is for. A request runs in the language of who is signed
 * in, and bringing a user up to date in that user's language, so what the app writes on the way
 * (a nudge, an answer, an amount) comes out in it without every function passing it on.
 * It imports nothing of the app, so every module can use it.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

export const LANGUAGES = ['en', 'nl'] as const;
export type Language = (typeof LANGUAGES)[number];
export const isLanguage = (v: unknown): v is Language => LANGUAGES.includes(v as Language);

const current = new AsyncLocalStorage<Language>();
/** The language of the work that is running; English outside a request or a user's work. */
export const language = (): Language => current.getStore() ?? 'en';
/** Runs `fn` in a language, with everything it starts. */
export const inLanguage = <T>(lang: Language, fn: () => T): T => current.run(lang, fn);
/** How dates and numbers are written in the running language. */
export const locale = () => (language() === 'nl' ? 'nl-NL' : 'en-GB');
