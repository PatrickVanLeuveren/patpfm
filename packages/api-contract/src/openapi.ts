/**
 * Writes the contract into docs/openapi.yaml: for each route in it, the schema of the request
 * body and of each answer replace what the file says. The rest of the file (summaries, tags,
 * parameters, the routes that are not in the contract yet) stays as it is.
 */
import { isMap, isScalar, parseDocument, type Document } from 'yaml';
import { contractRoutes } from './index.js';
import type { Route } from './route.js';

/** The shared answers in the file that a refusal (`Problem`) points to. */
const SHARED: Record<number, string> = {
  400: 'BadRequest',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'NotFound',
  409: 'Conflict',
  429: 'TooManyRequests',
};
const STATUS_TEXT: Record<number, string> = { 200: 'OK', 201: 'Created', 202: 'Accepted', 204: 'No content' };

/** The schema as plain JSON Schema for the file: without the backend's `errorMessage`. */
function plain(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(plain);
  if (schema === null || typeof schema !== 'object') return schema;
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([k]) => k !== 'errorMessage')
      .map(([k, v]) => [k, plain(v)]),
  );
}

const isProblem = (schema: unknown) => {
  const s = schema as { properties?: Record<string, unknown> };
  return !!s.properties && Object.keys(s.properties).sort().join() === 'error,field';
};

function overlay(doc: Document, r: Route) {
  const path = ['paths', r.url.replace(/:([A-Za-z]+)/g, '{$1}'), r.method.toLowerCase()];
  if (!isMap(doc.getIn(path)))
    throw new Error(
      `${r.method} ${r.url} is in the contract but not in docs/openapi.yaml: describe it there first (summary, tags, operationId)`,
    );
  if (r.schema.body)
    doc.setIn(
      [...path, 'requestBody'],
      doc.createNode({ required: true, content: { 'application/json': { schema: plain(r.schema.body) } } }),
    );
  for (const [code, schema] of Object.entries(r.schema.response)) {
    const status = Number(code);
    const at = [...path, 'responses', code];
    if (isProblem(schema) && SHARED[status]) {
      doc.setIn(at, doc.createNode({ $ref: `#/components/responses/${SHARED[status]}` }));
      continue;
    }
    const existing = doc.getIn([...at, 'description']);
    const description =
      (schema as { description?: string }).description ??
      (typeof existing === 'string' ? existing : (STATUS_TEXT[status] ?? 'OK'));
    const { description: _, ...body } = plain(schema) as Record<string, unknown>;
    doc.setIn(at, doc.createNode({ description, content: { 'application/json': { schema: body } } }));
  }
  // The answers in the file in the order of their status.
  const responses = doc.getIn([...path, 'responses']);
  const statusOf = (key: unknown) => Number(isScalar(key) ? key.value : key);
  if (isMap(responses)) responses.items.sort((a, b) => statusOf(a.key) - statusOf(b.key));
}

/** The OpenAPI file with the contract written in. Gives back the same text when it is up to date. */
export function withContract(yamlText: string, routes: Route[] = contractRoutes()): string {
  const doc = parseDocument(yamlText);
  for (const r of routes) overlay(doc, r);
  return doc.toString({ indentSeq: false, lineWidth: 0, singleQuote: true, flowCollectionPadding: false });
}
