import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  changeStatusInputSchema,
  createTaskInputSchema,
  listTasksQuerySchema,
  parseTaskText,
  quickAddInputSchema,
  snoozeInputSchema,
  updateTaskInputSchema,
} from '@tt/shared';
import { parse, requireUser } from '../../lib/http.js';
import { AppError } from '../../lib/errors.js';

const idParams = z.object({ id: z.coerce.number().int().positive() });

export const taskRoutes: FastifyPluginAsync = async (app) => {
  const { tasks, projects, settings } = app.services;

  /** Same rules as the chat bot: parse the text, resolve (or create) the #project. */
  app.post('/quick', async (req, reply) => {
    const user = requireUser(req);
    const { text } = parse(quickAddInputSchema, req.body);
    const s = await settings.get(user.id);
    const knownProjects = (await projects.list(user.id)).map((p) => p.name);
    const r = parseTaskText(text, { now: new Date(), timezone: s.timezone, knownProjects });
    if (!r.ok) throw new AppError(400, r.reason, r.message);
    const resolved = r.project ? await projects.findOrCreate(user.id, r.project, s.autoCreateProjects) : null;
    const task = await tasks.create(
      user.id,
      {
        title: r.title,
        dueAt: r.dueAt?.toISOString() ?? null,
        projectId: resolved?.project.id ?? null,
        priority: r.priority ?? 'normal',
      },
      'web',
    );
    return reply.status(201).send({ task, projectCreated: resolved?.created ?? false });
  });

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
