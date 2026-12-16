import type { FastifyPluginAsync } from 'fastify';
import { updateSettingsInputSchema } from '@tt/shared';
import { parse, requireUser } from '../../lib/http.js';

export const settingsRoutes: FastifyPluginAsync = async (app) => {
  const { settings } = app.services;

  app.get('/', async (req) => settings.get(requireUser(req).id));
  app.patch('/', async (req) => settings.update(requireUser(req).id, parse(updateSettingsInputSchema, req.body)));
};
