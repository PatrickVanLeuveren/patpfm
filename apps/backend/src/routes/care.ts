import type { FastifyInstance } from 'fastify';
import { Care, type ContractTypes } from '@patpfm/api-contract';
import { overview } from '../care.js';

export async function careRoutes(base: FastifyInstance) {
  const api = base.withTypeProvider<ContractTypes>();
  api.get('/api/care', { schema: Care.overview.schema }, async () => overview(false));
  api.post('/api/care/refresh', { schema: Care.refresh.schema }, async () => overview(true));
}
