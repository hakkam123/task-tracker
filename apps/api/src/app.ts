import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import { sql } from 'drizzle-orm';
import { ZodError } from 'zod';
import type { Config } from './config.js';
import type { Db } from './db/client.js';
import type { UserRow } from './db/schema.js';
import { AppError } from './lib/errors.js';
import { requireUser } from './lib/http.js';
import { AuthService } from './modules/auth/auth.service.js';
import { authRoutes, SESSION_COOKIE } from './modules/auth/auth.routes.js';
import { ProjectsService } from './modules/projects/projects.service.js';
import { projectRoutes } from './modules/projects/projects.routes.js';
import { SettingsService } from './modules/settings/settings.service.js';
import { settingsRoutes } from './modules/settings/settings.routes.js';
import { TasksService } from './modules/tasks/tasks.service.js';
import { taskRoutes } from './modules/tasks/tasks.routes.js';
import { dashboardRoutes } from './modules/dashboard/dashboard.routes.js';
import { PairingService } from './modules/channels/pairing.service.js';
import { channelRoutes } from './modules/channels/channels.routes.js';
import { ReminderPlanner } from './modules/reminders/planner.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: UserRow | null;
  }
  interface FastifyInstance {
    services: Services;
    config: Config;
  }
}

export interface Services {
  auth: AuthService;
  projects: ProjectsService;
  tasks: TasksService;
  settings: SettingsService;
  pairing: PairingService;
}

export function createServices(db: Db, config: Config, now?: () => Date): Services {
  const tasks = new TasksService(db, now);
  // Every task change re-plans its reminders in the same transaction.
  tasks.addListener(new ReminderPlanner(now));
  return {
    auth: new AuthService(db, config.SESSION_TTL_DAYS),
    projects: new ProjectsService(db),
    tasks,
    settings: new SettingsService(db),
    pairing: new PairingService(db, now),
  };
}

export interface BuildAppOptions {
  config: Config;
  db: Db;
  services?: Services;
  logger?: FastifyServerOptions['logger'];
}

export async function buildApp(opts: BuildAppOptions): Promise<FastifyInstance> {
  const { config, db } = opts;
  const app = Fastify({
    logger: opts.logger ?? { level: config.LOG_LEVEL },
    trustProxy: true,
    bodyLimit: 256 * 1024,
  });

  app.decorate('config', config);
  app.decorate('services', opts.services ?? createServices(db, config));
  app.decorateRequest('user', null);

  await app.register(cookie, { secret: config.SESSION_SECRET });
  await app.register(rateLimit, { global: false });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.status(400).send({
        error: 'validation_error',
        message: 'Input tidak valid',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({ error: err.code, message: err.message, details: err.details });
    }
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) req.log.error(err);
    return reply.status(status).send({
      error: status === 429 ? 'rate_limited' : status >= 500 ? 'internal_error' : 'bad_request',
      message: status >= 500 ? 'Terjadi kesalahan di server' : (err as Error).message,
    });
  });

  app.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: 'not_found', message: 'Route tidak ada' }));

  app.get('/healthz', async (_req, reply) => {
    try {
      await db.execute(sql`select 1`);
      return { ok: true };
    } catch {
      return reply.status(503).send({ ok: false });
    }
  });

  await app.register(
    async (api) => {
      // Resolve the session for every API request; routes decide if it is required.
      api.addHook('onRequest', async (req) => {
        const raw = req.cookies[SESSION_COOKIE];
        if (!raw) return;
        const unsigned = req.unsignCookie(raw);
        if (!unsigned.valid || !unsigned.value) return;
        req.user = await app.services.auth.userForSession(unsigned.value);
      });

      await api.register(authRoutes, { prefix: '/auth' });
      await api.register(async (priv) => {
        priv.addHook('onRequest', async (req) => {
          requireUser(req);
        });
        await priv.register(taskRoutes, { prefix: '/tasks' });
        await priv.register(projectRoutes, { prefix: '/projects' });
        await priv.register(dashboardRoutes, { prefix: '/dashboard' });
        await priv.register(settingsRoutes, { prefix: '/settings' });
        await priv.register(channelRoutes, { prefix: '/channels' });
      });
    },
    { prefix: '/api/v1' },
  );

  return app;
}
