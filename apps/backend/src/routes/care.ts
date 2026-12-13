import type { FastifyInstance } from 'fastify';
import { overview } from '../care.js';

export async function careRoutes(api: FastifyInstance) {
  api.get('/api/care', async () => overview(false));
  api.post('/api/care/refresh', async () => overview(true));
}
