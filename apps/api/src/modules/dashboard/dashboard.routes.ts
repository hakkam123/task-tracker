import type { FastifyPluginAsync } from 'fastify';
import type { DashboardSummaryDto } from '@tt/shared';
import { requireUser } from '../../lib/http.js';
import { localDayBounds, localWeekStart } from '../../lib/time.js';

export const dashboardRoutes: FastifyPluginAsync = async (app) => {
  const { tasks } = app.services;

  app.get('/summary', async (req): Promise<DashboardSummaryDto> => {
    const user = requireUser(req);
    const now = new Date();
    const day = localDayBounds(now, user.timezone);
    const [counts, upcoming] = await Promise.all([
      tasks.counts(user.id, { dayStart: day.start, dayEnd: day.end, weekStart: localWeekStart(now, user.timezone) }),
      tasks.upcoming(user.id, 5),
    ]);
    return { today: day.date, timezone: user.timezone, counts, upcoming };
  });
};
