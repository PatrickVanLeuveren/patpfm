import { Type, type Static } from 'typebox';
import { Answer, Body, Id, IdParams, Ok, OrNull, Problem, route } from './route.js';

/**
 * How much of the app a user sees. From "what can I spend" only to every figure with how it is
 * worked out; each group has a layout: the pages in the menu and the elements on them.
 */
export const EXPERIENCES = ['essentials', 'guided', 'planner', 'expert'] as const;
const Experience = (errorMessage?: string) =>
  Type.Enum(EXPERIENCES, {
    ...(errorMessage ? { errorMessage } : {}),
    description: 'essentials: just the basics; guided: staying on track; planner: planning ahead; expert: everything',
  });
export type Experience = (typeof EXPERIENCES)[number];

export const ELEMENT_WIDTHS = ['half', 'full'] as const;
export const ELEMENT_VARIANTS = ['full', 'simple'] as const;

/** One element on a page, as a layout shows it. */
export const LayoutElement = Answer({
  id: Type.String({ description: 'Which element of the page, as the list of pages names it' }),
  width: Type.Enum(ELEMENT_WIDTHS, { description: 'half: next to another half one; full: the whole row' }),
  variant: Type.Enum(ELEMENT_VARIANTS, { description: 'simple: the figure without what is behind it' }),
});
export type LayoutElement = Static<typeof LayoutElement>;

/** A layout: what is in the menu, and per page the elements that are shown, both in their order. */
export const Layout = Answer({
  nav: Type.Array(Type.String(), { description: 'The pages in the menu, in order' }),
  pages: Type.Record(Type.String(), Type.Array(LayoutElement), {
    description: 'Per page the elements it shows, in order; an element that is not listed is not shown',
  }),
});
export type Layout = Static<typeof Layout>;

/** The same as it is sent in: the width and the variant may be left out. */
const LayoutBody = {
  nav: Type.Array(Type.String({ maxLength: 40 }), {
    maxItems: 40,
    errorMessage: 'Give the pages of the menu as a list',
  }),
  pages: Type.Record(
    Type.String({ maxLength: 40 }),
    Type.Array(
      Type.Object({
        id: Type.String({ maxLength: 40 }),
        width: Type.Optional(Type.Enum(ELEMENT_WIDTHS)),
        variant: Type.Optional(Type.Enum(ELEMENT_VARIANTS)),
      }),
      { maxItems: 60 },
    ),
    { errorMessage: 'Give per page the list of elements it shows' },
  ),
};

/** What `/api/me` says about the screens of who is signed in. */
export const MyExperience = Answer({
  type: Experience(),
  personal: Type.Boolean({ description: 'This user has a layout of their own instead of the one of their group' }),
  layout: Layout,
});

const ExperienceInfo = Answer({
  key: Experience(),
  name: Type.String(),
  description: Type.String(),
});
export const ExperienceChoice = Answer({
  type: Experience(),
  chosenBy: Type.Enum(['app', 'user', 'administrator'], {
    description: 'app: chosen by the app from what the user has; user: chosen in Preferences',
  }),
  personal: Type.Boolean(),
  types: Type.Array(ExperienceInfo),
});
export type ExperienceChoice = Static<typeof ExperienceChoice>;

// ---- The admin side ----

const PageInfo = Answer({
  id: Type.String(),
  name: Type.String(),
  inMenu: Type.Boolean({ description: 'Can be put in the menu' }),
  needs: OrNull(Type.String(), { description: 'Only in the menu of a user who has this, such as a mortgage' }),
  elements: Type.Array(
    Answer({
      id: Type.String(),
      name: Type.String(),
      about: Type.String(),
      width: Type.Enum(ELEMENT_WIDTHS, { description: 'The width it has unless a layout says otherwise' }),
      variants: Type.Boolean({ description: 'Has a simple variant' }),
      required: Type.Boolean({ description: 'Always on the page: the page does not work without it' }),
      sizable: Type.Boolean({
        description: 'A layout chooses its width; false: it has a place of its own on the page',
      }),
    }),
  ),
});
export type PageInfo = Static<typeof PageInfo>;

export const LayoutView = Answer({
  id: Type.String({ description: 'An id, or builtin:<group> for a layout that comes with the app' }),
  name: Type.String(),
  description: Type.String(),
  builtIn: Type.Boolean({ description: 'Comes with the app and cannot be changed; make a copy to change it' }),
  layout: Layout,
  groups: Type.Array(Experience(), { description: 'The groups that get this layout' }),
  users: Type.Integer({ description: 'How many users have it as a layout of their own' }),
});
export type LayoutView = Static<typeof LayoutView>;

export const ExperienceUser = Answer({
  id: Id(),
  name: Type.String(),
  login: OrNull(Type.String()),
  type: Experience(),
  chosenBy: Type.Enum(['app', 'user', 'administrator']),
  suggested: Experience(),
  reasons: Type.Array(Type.String(), { description: 'What the app sees that makes it suggest that group' }),
  layoutId: OrNull(Id(), { description: 'The layout of their own, if they have one' }),
});
export type ExperienceUser = Static<typeof ExperienceUser>;

export const LayoutsAnswer = Answer({
  pages: Type.Array(PageInfo),
  groups: Type.Array(
    Answer({
      key: Experience(),
      name: Type.String(),
      description: Type.String(),
      who: Type.String({ description: 'Who the group is for and what they want from the app' }),
      layoutId: Type.String(),
      users: Type.Integer(),
    }),
  ),
  layouts: Type.Array(LayoutView),
  users: Type.Array(ExperienceUser),
});
export type LayoutsAnswer = Static<typeof LayoutsAnswer>;

const nameField = Type.String({
  minLength: 1,
  maxLength: 80,
  errorMessage: 'Give the layout a name (80 characters at most)',
});
const descriptionField = Type.String({ maxLength: 300, errorMessage: 'Keep the description under 300 characters' });

export const LayoutCreate = Body({
  name: nameField,
  description: Type.Optional(descriptionField),
  copyOf: Type.String({
    maxLength: 60,
    errorMessage: 'Say which layout to start from',
    description: 'The id of the layout the new one starts as a copy of',
  }),
  forUser: Type.Optional(Id({ errorMessage: 'That user does not exist', description: 'Give it to this user at once' })),
});
export const LayoutChange = Body({ name: nameField, description: descriptionField, ...LayoutBody });
export type LayoutChange = Static<typeof LayoutChange>;

export const Experiences = {
  /** The group of who is signed in, and the groups to choose from. */
  mine: route('GET', '/api/experience', { response: { 200: ExperienceChoice } }),
  /** The user chooses how much they see; a layout of their own, if they had one, makes way for the group's. */
  choose: route('PUT', '/api/experience', {
    body: Body({ type: Experience('Choose how much you want to see') }),
    response: { 200: ExperienceChoice, 400: Problem },
  }),
  /** Administrators: the pages and their elements, the groups, the layouts and who gets which. */
  layouts: route('GET', '/api/admin/layouts', { response: { 200: LayoutsAnswer, 403: Problem } }),
  create: route('POST', '/api/admin/layouts', {
    body: LayoutCreate,
    response: { 201: Answer({ id: Id() }), 400: Problem, 403: Problem, 404: Problem },
  }),
  change: route('PUT', '/api/admin/layouts/:id', {
    params: IdParams,
    body: LayoutChange,
    response: { 200: Ok, 400: Problem, 403: Problem, 404: Problem },
  }),
  remove: route('DELETE', '/api/admin/layouts/:id', {
    params: IdParams,
    response: { 200: Ok, 403: Problem, 404: Problem, 409: Problem },
  }),
  /** Which layout the users of a group get. */
  assign: route('PUT', '/api/admin/experiences/:id/layout', {
    params: IdParams,
    body: Body({
      layoutId: Type.String({
        maxLength: 60,
        errorMessage: 'Choose a layout',
        description: 'A layout, or builtin:<group> for the one that comes with the app',
      }),
    }),
    response: { 200: Ok, 400: Problem, 403: Problem, 404: Problem },
  }),
  /** The group of one user, and their own layout (null: the one of their group). */
  user: route('PATCH', '/api/admin/users/:id/experience', {
    params: IdParams,
    body: Body({
      type: Type.Optional(Experience('Choose one of the groups')),
      layoutId: Type.Optional(OrNull(Id({ errorMessage: 'That layout does not exist' }))),
    }),
    response: { 200: Ok, 400: Problem, 403: Problem, 404: Problem },
  }),
};
