import { Type, type Static } from 'typebox';
import { Answer, Id, OrNull, route } from './route.js';

export const CategoryView = Answer({
  id: Id(),
  path: Type.String({ description: 'Where it sits in the tree, e.g. living.housing.energy' }),
  level: Type.Integer({ minimum: 1, maximum: 4 }),
  name: Type.String(),
  label: Type.String({ description: 'The names from the top down to this one, e.g. Living › Housing' }),
  icon: Type.String(),
  kind: Type.Enum(['income', 'expense', 'transfer']),
  parentId: OrNull(Id()),
});
export type CategoryView = Static<typeof CategoryView>;

/** A made-up person whose data can be loaded, or a calculation tried on. */
export const ExamplePerson = Answer({
  key: Type.String(),
  name: Type.String({ description: 'Who they are, e.g. Studying, living with parents' }),
  age: Type.Integer(),
  home: Type.String(),
  summary: Type.String({ description: 'Their income and spending in a few sentences' }),
});
export type ExamplePerson = Static<typeof ExamplePerson>;

export const Reference = {
  /** Every category, parents before their children. */
  categories: route('GET', '/api/categories', { response: { 200: Type.Array(CategoryView) } }),
  /** The example persons. */
  prototypes: route('GET', '/api/prototypes', { response: { 200: Type.Array(ExamplePerson) } }),
};
