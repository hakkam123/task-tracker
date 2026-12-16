import type { FastifyPluginAsync } from 'fastify';
import { loginInputSchema } from '@tt/shared';
import { parse, requireUser } from '../../lib/http.js';
import { AppError } from '../../lib/errors.js';
import { toUserDto } from './auth.service.js';

export const SESSION_COOKIE = 'tt_session';

export const authRoutes: FastifyPluginAsync = async (app) => {
  const { auth } = app.services;

  app.post(
    '/login',
    {
      config: {
        rateLimit: { max: app.config.LOGIN_RATE_LIMIT_PER_MIN, timeWindow: '1 minute' },
      },
    },
    async (req, reply) => {
      const input = parse(loginInputSchema, req.body);
      const user = await auth.verifyCredentials(input.email, input.password);
      if (!user) throw new AppError(401, 'invalid_credentials', 'Email atau password salah');
      const { token, expiresAt } = await auth.createSession(user.id);
      reply.setCookie(SESSION_COOKIE, token, {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure: app.config.COOKIE_SECURE,
        signed: true,
        expires: expiresAt,
      });
      return { user: toUserDto(user) };
    },
  );

  app.post('/logout', async (req, reply) => {
    const raw = req.cookies[SESSION_COOKIE];
    if (raw) {
      const unsigned = req.unsignCookie(raw);
      if (unsigned.valid && unsigned.value) await auth.destroySession(unsigned.value);
    }
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/me', async (req) => ({ user: toUserDto(requireUser(req)) }));
};
