import { Type, type Static } from 'typebox';
import { MyExperience } from './experience.js';
import { Answer, Body, Day, Ok, OrNull, Problem, route } from './route.js';

/** The colour themes the web app knows; the colours themselves are in its style sheet. */
export const COLOR_THEMES = ['violet', 'ocean', 'forest', 'sunset', 'rose', 'slate'] as const;
export const COLOR_MODES = ['system', 'light', 'dark'] as const;

const lookFields = {
  theme: Type.Enum(COLOR_THEMES, { errorMessage: `Choose one of the themes: ${COLOR_THEMES.join(', ')}` }),
  mode: Type.Enum(COLOR_MODES, { errorMessage: 'Choose light, dark or the same as your device' }),
};
export const Look = Answer(lookFields);
export type Look = Static<typeof Look>;
export const LookBody = Body(lookFields);

export const LANGUAGES = ['en', 'nl'] as const;
const languageFields = {
  language: Type.Enum(LANGUAGES, { errorMessage: 'Choose English or Dutch', description: 'en: English; nl: Dutch' }),
};
export const LanguageChoice = Answer(languageFields);
export type Language = Static<typeof LanguageChoice>['language'];

export const Me = Answer({
  name: Type.String(),
  login: OrNull(Type.String()),
  role: Type.Enum(['administrator', 'user']),
  currency: Type.String(),
  today: Day({ description: "Today in the app's time zone" }),
  timeZone: Type.String({
    description: 'The time zone the app counts days in (APP_TIME_ZONE, default Europe/Amsterdam)',
  }),
  adminParts: Type.Boolean(),
  adminAccess: Type.Enum(['everyone', 'administrators']),
  look: Look,
  ...languageFields,
  products: Answer({
    mortgage: Type.Boolean({ description: 'A mortgage is filled in: the Mortgage page is in the menu' }),
    investment: Type.Boolean({ description: 'An investment plan is filled in: the Investments page is in the menu' }),
  }),
  experience: MyExperience,
});
export type Me = Static<typeof Me>;

export const LoginBody = Body({
  name: Type.Optional(
    Type.String({
      maxLength: 200,
      errorMessage: 'Fill in your name',
      description: 'Sign-in name; empty for the owner',
    }),
  ),
  password: Type.Optional(
    Type.String({
      maxLength: 1000,
      errorMessage: 'Fill in your password',
      description: 'Without it, or when it is wrong, the answer is 401',
    }),
  ),
});
export type LoginBody = Static<typeof LoginBody>;

export const Session = {
  /** Signs in: with a name, an added user with their own password; without, the first user with the server's password. */
  login: route('POST', '/api/login', {
    body: LoginBody,
    response: { 200: Ok, 400: Problem, 401: Problem, 429: Problem },
  }),
  logout: route('POST', '/api/logout', { response: { 200: Ok } }),
  me: route('GET', '/api/me', { response: { 200: Me } }),
  /** How the app looks for this user: a colour theme, and light, dark or as the device has it. */
  look: route('PUT', '/api/look', { body: LookBody, response: { 200: Look, 400: Problem } }),
  /** The language the app speaks to this user: its screens, its messages and what it writes from then on. */
  language: route('PUT', '/api/language', {
    body: Body(languageFields),
    response: { 200: LanguageChoice, 400: Problem },
  }),
};
