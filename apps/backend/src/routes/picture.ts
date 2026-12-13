import type { FastifyInstance } from 'fastify';
import { today } from '../dates.js';
import { tx } from '../db.js';
import { loadPicture } from '../picture.js';

export async function pictureRoutes(api: FastifyInstance) {
  api.get('/api/picture', async (req) => {
    const months = Number((req.query as { months?: string }).months);
    return tx((c) =>
      loadPicture(c, req.userId, today(), Number.isInteger(months) && months >= 3 && months <= 36 ? months : 24),
    );
  });
}
