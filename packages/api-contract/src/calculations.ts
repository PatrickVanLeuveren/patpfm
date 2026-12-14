import { Type, type Static } from 'typebox';
import { Answer, Body, Id, IdParams, Moment, OrNull, Problem, route } from './route.js';

export const VALUE_TYPES = ['money', 'number', 'percentage', 'boolean'] as const;
/** What a calculation shows when its guard is not met: nothing, a sentence, or another calculation. */
export const GUARD_OTHERWISE = ['nothing', 'sentence', 'calculation'] as const;

/** A value worked out by a block or a calculation. */
export const CalcValue = Answer(
  {
    type: Type.Enum(VALUE_TYPES),
    value: Type.Union([Type.Number(), Type.Boolean(), Type.Null()], {
      description: 'Amounts in cents. null: no value',
    }),
    why: Type.Optional(
      Type.String({
        description:
          'Why there is no value, for the user: too little bank data, a division by zero, nothing to read, or the sentence of a guard',
      }),
    ),
  },
  'A value worked out by a block or a calculation',
);
export type CalcValue = Static<typeof CalcValue>;

/** A block or a calculation: its value, or what is wrong. */
export const NodeResult = Answer(
  { value: Type.Optional(CalcValue), error: Type.Optional(Type.String({ description: 'What to fix' })) },
  'A value, or what to fix',
);
export type NodeResult = Static<typeof NodeResult>;

const guardFields = {
  months: Type.Optional(
    Type.Integer({
      minimum: 1,
      maximum: 24,
      errorMessage: 'Needs: choose 1 to 24 months of bank data',
      description: 'At least this many full calendar months of bank data',
    }),
  ),
  income: Type.Optional(
    Type.Boolean({
      errorMessage: 'Needs: a regular income is yes or no',
      description: 'A regular income found in the bank data',
    }),
  ),
  otherwise: Type.Enum(GUARD_OTHERWISE, {
    errorMessage: 'Choose what to show when it is not met',
    description:
      '`nothing`: the result and the outputs have no value (widgets stay away, rules do not fire); `sentence`: the same, with `sentence` as the reason, which a widget shows; `calculation`: the result and the outputs of `calculation`',
  }),
  sentence: Type.Optional(Type.String({ maxLength: 160, errorMessage: 'The sentence is 160 characters at most' })),
  calculation: Type.Optional(Id({ errorMessage: 'Choose the calculation to use instead' })),
};
/** What a calculation needs before its outcome counts, and what it shows otherwise. */
export const GraphGuard = Type.Object(guardFields, {
  description: 'What the calculation needs before its outcome counts, and what it shows otherwise',
  errorMessage: 'Not a guard',
});
const GuardView = Answer(
  guardFields,
  'What the calculation needs before its outcome counts, and what it shows otherwise',
);
export type GraphGuard = Static<typeof GraphGuard>;

/** The guard as worked out today. */
export const GuardResult = Answer(
  {
    met: Type.Boolean(),
    why: OrNull(Type.String({ description: 'Why it is not met' })),
    otherwise: Type.Enum(GUARD_OTHERWISE),
  },
  'The guard as worked out today',
);
export type GuardResult = Static<typeof GuardResult>;

/** A calculation's graph as stored. */
export const GraphView = Answer(
  {
    nodes: Type.Array(
      Answer({
        id: Type.String(),
        type: Type.String({ description: 'A block type of the catalog' }),
        params: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
        x: Type.Optional(Type.Number()),
        y: Type.Optional(Type.Number()),
      }),
    ),
    edges: Type.Array(Answer({ from: Type.String(), to: Type.String(), port: Type.String() })),
    output: OrNull(Type.String({ description: 'The block that is the result' })),
    outputs: Type.Optional(Type.Array(Answer({ name: Type.String(), node: Type.String() }))),
    guard: Type.Optional(OrNull(GuardView)),
  },
  'Blocks, the connections between them, the result and the named outputs',
);
export type GraphView = Static<typeof GraphView>;

const graphBody = Type.Object(
  {
    nodes: Type.Array(Type.Object({ id: Type.String(), type: Type.String() })),
    edges: Type.Array(Type.Object({ from: Type.String(), to: Type.String(), port: Type.String() })),
    output: OrNull(Type.String()),
    outputs: Type.Optional(Type.Array(Type.Object({ name: Type.String(), node: Type.String() }))),
    guard: Type.Optional(OrNull(GraphGuard)),
  },
  { errorMessage: 'graph is missing or too large', description: 'As `GraphView`; the blocks are checked one by one' },
);

/** A calculation to save. */
export const CalcBody = Body({
  name: Type.String({
    minLength: 1,
    maxLength: 80,
    pattern: '\\S',
    errorMessage: 'Give the calculation a name (80 characters at most)',
  }),
  description: Type.Optional(OrNull(Type.String({ maxLength: 500, errorMessage: 'Description is too long' }))),
  graph: graphBody,
});
export type CalcBody = Static<typeof CalcBody>;

/** A calculation that cannot be saved: the sentence, and the problem per block (`''` is the whole). */
export const CalcProblem = Answer(
  {
    error: Type.String(),
    field: Type.Optional(Type.String()),
    problems: Type.Optional(Type.Record(Type.String(), Type.String())),
  },
  'A sentence for the user; `problems` per block id',
);

const summary = {
  id: Id(),
  ref: OrNull(Type.String({ description: 'Set for system calculations, such as `sys.free_to_spend`' })),
  name: Type.String(),
  description: OrNull(Type.String()),
  system: Type.Boolean(),
  version: Type.Integer({ description: 'The active version' }),
  updatedAt: Moment(),
};

/** A calculation in the list, with its value today. */
export const CalcListItem = Answer({
  ...summary,
  blocks: Type.Integer(),
  result: NodeResult,
  fields: Type.Record(Type.String(), NodeResult, { description: 'The named outputs' }),
  slots: Type.Array(Type.String(), { description: 'Where it is pinned' }),
});

/** One calculation, with the value of every block today. */
export const CalcView = Answer({
  ...summary,
  graph: GraphView,
  result: NodeResult,
  nodes: Type.Record(Type.String(), NodeResult, { description: 'Per block id' }),
  fields: Type.Record(Type.String(), NodeResult, { description: 'The named outputs' }),
  guard: Type.Optional(GuardResult),
  usedBy: Type.Array(Answer({ id: Id(), name: Type.String() }), { description: 'Calculations that use it' }),
});
export type CalcView = Static<typeof CalcView>;

/** How much bank data an example person has when a calculation is tried on them. */
export const EXAMPLE_DATA = ['two_years', 'six_months', 'two_months', 'three_weeks', 'none'] as const;
export type ExampleData = (typeof EXAMPLE_DATA)[number];

/** Someone made up to try a calculation on, instead of your own data. */
export const CalcExample = Type.Object(
  {
    person: Type.String({
      description: 'The key of an example person, from `GET /api/prototypes`',
      errorMessage: 'Choose an example person',
    }),
    data: Type.Enum(EXAMPLE_DATA, {
      description:
        'Their bank data: the last two years (all of it), six months, two months or three weeks of it, or none yet (no accounts; only their buffer and goals)',
      errorMessage: 'Choose how much bank data the example person has',
    }),
  },
  {
    description:
      'Try it on an example person instead of your own data. They are made up for this request only and are gone again afterwards.',
    errorMessage: 'Not an example person',
  },
);
export type CalcExample = Static<typeof CalcExample>;

/** A graph worked out without saving it. */
export const CalcPreview = Answer({
  result: NodeResult,
  nodes: Type.Record(Type.String(), NodeResult, { description: 'Per block id' }),
  fields: Type.Record(Type.String(), NodeResult, { description: 'The named outputs' }),
  guard: Type.Optional(GuardResult),
});
export type CalcPreview = Static<typeof CalcPreview>;

export const Calculations = {
  /** All calculations the user can see, with their value today. */
  list: route('GET', '/api/calculations', { response: { 200: Type.Array(CalcListItem) } }),
  /** One calculation with the value of every block, and its guard. */
  get: route('GET', '/api/calculations/:id', { params: IdParams, response: { 200: CalcView, 404: Problem } }),
  /** Makes a calculation of your own. */
  create: route('POST', '/api/calculations', {
    body: CalcBody,
    response: { 201: Answer({ id: Id() }), 400: CalcProblem },
  }),
  /** Saves a new version of a calculation of your own and makes it the active one. */
  change: route('PUT', '/api/calculations/:id', {
    params: IdParams,
    body: CalcBody,
    response: { 200: Answer({ id: Id(), version: Type.Integer() }), 400: CalcProblem, 404: Problem },
  }),
  /** Works out a graph without saving it, so the editor can show every block's value. */
  preview: route('POST', '/api/calculations/preview', {
    body: Body({
      graph: graphBody,
      id: Type.Optional(
        Type.String({
          description: 'The calculation being edited, so it cannot use itself',
          errorMessage: 'Not an id',
        }),
      ),
      example: Type.Optional(CalcExample),
    }),
    response: { 200: CalcPreview, 400: Problem, 429: Problem },
  }),
};
