import { Experiences, type ContractTypes } from '@patpfm/api-contract';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { pool, txAnswer } from '../db.js';
import {
  assignLayout,
  changeLayout,
  chooseExperience,
  cleanLayout,
  createLayout,
  experienceOf,
  isExperience,
  layoutsOverview,
  removeLayout,
  setUserExperience,
  shownGroups,
} from '../experience.js';

/** How much of the app a user sees: their group, and for administrators the layouts behind the groups. */
export async function experienceRoutes(base: FastifyInstance) {
  const api = base.withTypeProvider<ContractTypes>();
  const mine = async (userId: string) => {
    const { type, chosenBy, personal } = await experienceOf(pool, userId);
    return { type, chosenBy, personal, types: shownGroups() };
  };
  api.get('/api/experience', { schema: Experiences.mine.schema }, (req) => mine(req.userId));
  api.put('/api/experience', { schema: Experiences.choose.schema }, async (req) => {
    await chooseExperience(pool, req.userId, req.body.type);
    return mine(req.userId);
  });

  // Layouts decide what every user sees: administrators only, whoever the admin side is shown to.
  // Checked before the body is: a user is told no, not what was wrong with what they sent.
  const adminOnly = async (req: FastifyRequest, reply: FastifyReply) => {
    if (req.role !== 'administrator')
      return reply.code(403).send({ error: 'Only an administrator can change what users see' });
  };

  api.get('/api/admin/layouts', { schema: Experiences.layouts.schema, preValidation: adminOnly }, async () =>
    layoutsOverview(pool),
  );
  api.post(
    '/api/admin/layouts',
    { schema: Experiences.create.schema, preValidation: adminOnly },
    async (req, reply) => {
      return txAnswer(reply, async (c, reply) => {
        const made = await createLayout(c, req.body);
        return 'error' in made ? reply.code(made.status).send({ error: made.error }) : reply.code(201).send(made);
      });
    },
  );
  api.put(
    '/api/admin/layouts/:id',
    { schema: Experiences.change.schema, preValidation: adminOnly },
    async (req, reply) => {
      const { name, description, nav, pages } = req.body;
      if (!name.trim())
        return reply.code(400).send({ error: 'Give the layout a name (80 characters at most)', field: 'name' });
      const layout = cleanLayout({ nav, pages });
      if ('error' in layout) return reply.code(400).send(layout);
      return txAnswer(reply, async (c, reply) =>
        (await changeLayout(c, req.params.id, name, description, layout))
          ? { ok: true as const }
          : reply.code(404).send({ error: 'Not found' }),
      );
    },
  );
  api.delete(
    '/api/admin/layouts/:id',
    { schema: Experiences.remove.schema, preValidation: adminOnly },
    async (req, reply) => {
      return txAnswer(reply, async (c, reply) => {
        const r = await removeLayout(c, req.params.id);
        if (r === 'missing') return reply.code(404).send({ error: 'Not found' });
        if (r === 'in-use')
          return reply.code(409).send({ error: 'A group uses this layout. Give the group another layout first.' });
        return { ok: true as const };
      });
    },
  );
  api.put(
    '/api/admin/experiences/:id/layout',
    { schema: Experiences.assign.schema, preValidation: adminOnly },
    async (req, reply) => {
      const key = req.params.id;
      if (!isExperience(key)) return reply.code(404).send({ error: 'Not found' });
      return txAnswer(reply, async (c, reply) =>
        (await assignLayout(c, key, req.body.layoutId))
          ? { ok: true as const }
          : reply.code(400).send({
              error: 'Choose a layout you made, or the one that comes with the app for this group',
              field: 'layoutId',
            }),
      );
    },
  );
  api.patch(
    '/api/admin/users/:id/experience',
    { schema: Experiences.user.schema, preValidation: adminOnly },
    async (req, reply) => {
      return txAnswer(reply, async (c, reply) => {
        const r = await setUserExperience(c, req.params.id, req.body);
        if (r === 'no-user') return reply.code(404).send({ error: 'Not found' });
        if (r === 'no-layout') return reply.code(400).send({ error: 'That layout does not exist', field: 'layoutId' });
        return { ok: true as const };
      });
    },
  );
}
