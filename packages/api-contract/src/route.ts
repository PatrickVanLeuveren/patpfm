import { Type, type TObject, type TProperties, type TSchema, type TSchemaOptions } from 'typebox';

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** What a route takes and answers: the parts of a request it reads, and an answer per status. */
export interface RouteSchema {
  params?: TSchema;
  querystring?: TSchema;
  body?: TSchema;
  response: Record<number, TSchema>;
}

/** One route of the API. `url` is written as Fastify writes it, with `:id` for a path parameter. */
export interface Route<S extends RouteSchema = RouteSchema> {
  method: Method;
  url: string;
  schema: S;
}

/** Declares a route; the backend registers it with `schema`, the web app takes its types from it. */
export const route = <const S extends RouteSchema>(method: Method, url: string, schema: S): Route<S> => ({
  method,
  url,
  schema,
});

/**
 * An answer: an object with exactly these fields. Extra fields are not allowed, so the tests notice
 * when the backend sends something the contract does not say.
 */
export const Answer = <P extends TProperties>(properties: P, description?: string): TObject<P> =>
  Type.Object(properties, { additionalProperties: false, ...(description ? { description } : {}) });

/**
 * A request body. `errorMessage` on a field is the sentence the user sees when that field is wrong
 * or missing; the backend answers it as `{ error, field }`.
 */
export const Body = <P extends TProperties>(properties: P): TObject<P> => Type.Object(properties);

/** Options of a schema: `errorMessage` is what the user sees when the value is wrong; other JSON Schema keywords pass through. */
export type Options = TSchemaOptions & { errorMessage?: string };

/** A day, `YYYY-MM-DD`. */
export const Day = (options: Options = {}) => Type.String({ format: 'date', ...options });
/** A moment, ISO 8601 in UTC. */
export const Moment = () => Type.String({ format: 'date-time' });
/** An id. */
export const Id = (options: Options = {}) => Type.String({ format: 'uuid', ...options });
/** An amount in cents. */
export const Cents = (options: Options = {}) => Type.Integer(options);
/** A value or null. */
export const OrNull = <T extends TSchema>(t: T, options: Options = {}) => Type.Union([t, Type.Null()], options);

/** Every refusal: a sentence for the user, and the field it is about when there is one. */
export const Problem = Answer(
  { error: Type.String(), field: Type.Optional(Type.String()) },
  'A sentence for the user; `field` names the field it is about',
);
/** The id in the path. Not checked as a uuid: an id that does not exist is "Not found", whatever it looks like. */
export const IdParams = Type.Object({ id: Type.String() });
export const Ok = Answer({ ok: Type.Literal(true) });
