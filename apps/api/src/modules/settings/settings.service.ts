import { eq } from 'drizzle-orm';
import type { SettingsDto, UpdateSettingsInput } from '@tt/shared';
import type { Db } from '../../db/client.js';
import { DEFAULT_REMINDER_OFFSETS, settings, users } from '../../db/schema.js';
import { notFound } from '../../lib/errors.js';

export class SettingsService {
  constructor(private readonly db: Db) {}

  async get(userId: number): Promise<SettingsDto> {
    const user = await this.db.query.users.findFirst({ where: eq(users.id, userId) });
    if (!user) throw notFound('User');
    let row = await this.db.query.settings.findFirst({ where: eq(settings.userId, userId) });
    if (!row) {
      await this.db.insert(settings).values({ userId, defaultReminderOffsets: DEFAULT_REMINDER_OFFSETS });
      row = (await this.db.query.settings.findFirst({ where: eq(settings.userId, userId) }))!;
    }
    return {
      timezone: user.timezone,
      dailyDigestTime: row.dailyDigestTime,
      defaultReminderOffsets: row.defaultReminderOffsets,
      quietHours: row.quietHours ?? null,
      autoCreateProjects: row.autoCreateProjects,
    };
  }

  async update(userId: number, input: UpdateSettingsInput): Promise<SettingsDto> {
    await this.get(userId); // ensures the row exists
    await this.db.transaction(async (tx) => {
      if (input.timezone !== undefined) {
        await tx.update(users).set({ timezone: input.timezone }).where(eq(users.id, userId));
      }
      const { timezone: _tz, ...rest } = input;
      if (Object.keys(rest).length > 0) {
        await tx.update(settings).set(rest).where(eq(settings.userId, userId));
      }
    });
    return this.get(userId);
  }
}
