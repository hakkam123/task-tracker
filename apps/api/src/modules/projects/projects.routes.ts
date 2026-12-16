import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { createProjectInputSchema, listProjectsQuerySchema, updateProjectInputSchema } from '@tt/shared';
import { parse, requireUser } from '../../lib/http.js';

const idParams = z.object({ id: z.coerce.number().int().positive() });

export const projectRoutes: FastifyPluginAsync = async (app) => {
  const { projects } = app.services;

  app.get('/', async (req) => {
    const { includeArchived } = parse(listProjectsQuerySchema, req.query);
    return { items: await projects.list(requireUser(req).id, includeArchived) };
  });

  app.post('/', async (req, reply) => {
    const project = await projects.create(requireUser(req).id, parse(createProjectInputSchema, req.body));
    return reply.status(201).send(project);
  });

  app.get('/:id', async (req) => projects.get(requireUser(req).id, parse(idParams, req.params).id));

  app.patch('/:id', async (req) =>
    projects.update(requireUser(req).id, parse(idParams, req.params).id, parse(updateProjectInputSchema, req.body)),
  );

  app.delete('/:id', async (req, reply) => {
    await projects.remove(requireUser(req).id, parse(idParams, req.params).id);
    return reply.status(204).send();
  });
};
