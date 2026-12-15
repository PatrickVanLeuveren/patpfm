/**
 * Checks requests, and in the tests answers, against the schemas of the API contract
 * (`@patpfm/api-contract`), and turns what is wrong into the sentence the user sees.
 *
 * A body is taken as it is sent: "12" is not a number. The path and the query string are text,
 * so numbers and booleans are read from them.
 */
import { t } from './i18n.js';
import { Ajv, type ErrorObject, type ValidateFunction } from 'ajv';
import addFormatsModule from 'ajv-formats';

// ajv-formats is CommonJS: its function is the module itself.
const addFormats = addFormatsModule as unknown as (ajv: Ajv, formats: string[]) => Ajv;

function checker(coerceTypes: boolean) {
  const ajv = new Ajv({ coerceTypes, allErrors: false, verbose: true, keywords: ['errorMessage'] });
  addFormats(ajv, ['date', 'date-time', 'uuid']);
  return ajv;
}
const bodies = checker(false);
const text = checker(true);
const answers = checker(false);

/** The check for one part of a request: `body`, or `params` and `querystring`, which are text. */
export const compileRequest = (schema: object, part: string): ValidateFunction =>
  (part === 'body' ? bodies : text).compile(schema);

const answerChecks = new WeakMap<object, ValidateFunction>();
/** What is wrong with an answer as it goes out as JSON, or null when it follows its schema. */
export function answerProblem(schema: object, payload: unknown): string | null {
  let check = answerChecks.get(schema);
  if (!check) answerChecks.set(schema, (check = answers.compile(schema)));
  return check(JSON.parse(JSON.stringify(payload))) ? null : answers.errorsText(check.errors, { dataVar: 'answer' });
}

type Schema = { errorMessage?: string; properties?: Record<string, Schema> } | undefined;

/**
 * The refusal for a request that does not follow its schema: the `errorMessage` of the field that
 * is wrong or missing, and that field. Without one, a general sentence that names the field.
 */
export function problemOf(errors: ErrorObject[]): { error: string; field?: string } {
  const fieldOf = (e: ErrorObject) => {
    const path = e.instancePath.split('/').filter(Boolean);
    if (e.keyword === 'required') path.push(String(e.params.missingProperty));
    return path[0];
  };
  for (const e of errors) {
    const schema = e.parentSchema as Schema;
    const message =
      e.keyword === 'required'
        ? schema?.properties?.[String(e.params.missingProperty)]?.errorMessage
        : schema?.errorMessage;
    if (message) return { error: message, field: fieldOf(e) };
  }
  const field = errors[0] ? fieldOf(errors[0]) : undefined;
  return field ? { error: t('{field} is not valid', { field }), field } : { error: 'Send the fields as a JSON object' };
}
