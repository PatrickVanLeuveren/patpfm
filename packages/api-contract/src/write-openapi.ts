/** `pnpm --filter @patpfm/api-contract openapi`: writes the contract into docs/openapi.yaml. */
import { readFileSync, writeFileSync } from 'node:fs';
import { withContract } from './openapi.js';

const file = new URL('../../../docs/openapi.yaml', import.meta.url);
const before = readFileSync(file, 'utf8');
const after = withContract(before);
writeFileSync(file, after);
console.log(after === before ? 'docs/openapi.yaml was up to date' : 'docs/openapi.yaml now follows the contract');
