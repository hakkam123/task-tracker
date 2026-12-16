import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { CHANNELS } from '@tt/shared';
import { parse, requireUser } from '../../lib/http.js';

const pairInput = z.object({ channel: z.enum(CHANNELS) });
const idParams = z.object({ id: z.coerce.number().int().positive() });

export const channelRoutes: FastifyPluginAsync = async (app) => {
  const { pairing } = app.services;

  app.get('/', async (req) => ({ items: await pairing.list(requireUser(req).id) }));

  /** Returns a 6-digit code to send to the bot. Valid 10 minutes; a new code voids the old one. */
  app.post('/pair', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { channel } = parse(pairInput, req.body);
    return reply.status(201).send(await pairing.createCode(requireUser(req).id, channel));
  });

  app.delete('/:id', async (req, reply) => {
    await pairing.unlink(requireUser(req).id, parse(idParams, req.params).id);
    return reply.status(204).send();
  });
};
