import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  changeStatusInputSchema,
  createTaskInputSchema,
  listTasksQuerySchema,
  snoozeInputSchema,
  updateTaskInputSchema,
} from '@tt/shared';
import { parse, requireUser } from '../../lib/http.js';

const idParams = z.object({ id: z.coerce.number().int().positive() });

export const taskRoutes: FastifyPluginAsync = async (app) => {
  const { tasks } = app.services;

  app.get('/', async (req) => tasks.list(requireUser(req).id, parse(listTasksQuerySchema, req.query)));

  app.post('/', async (req, reply) => {
    const task = await tasks.create(requireUser(req).id, parse(createTaskInputSchema, req.body), 'web');
    return reply.status(201).send(task);
  });

  app.get('/:id', async (req) => tasks.get(requireUser(req).id, parse(idParams, req.params).id));

  app.patch('/:id', async (req) =>
    tasks.update(requireUser(req).id, parse(idParams, req.params).id, parse(updateTaskInputSchema, req.body), 'web'),
  );

  app.delete('/:id', async (req, reply) => {
    await tasks.remove(requireUser(req).id, parse(idParams, req.params).id);
    return reply.status(204).send();
  });

  app.post('/:id/status', async (req) =>
    tasks.setStatus(
      requireUser(req).id,
      parse(idParams, req.params).id,
      parse(changeStatusInputSchema, req.body).status,
      'web',
    ),
  );

  app.post('/:id/snooze', async (req) =>
    tasks.snooze(requireUser(req).id, parse(idParams, req.params).id, parse(snoozeInputSchema, req.body), 'web'),
  );

  app.get('/:id/events', async (req) => ({
    items: await tasks.events(requireUser(req).id, parse(idParams, req.params).id),
  }));
};
