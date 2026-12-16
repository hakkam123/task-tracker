import { and, asc, eq, isNotNull, isNull, lt, lte, ne, or } from 'drizzle-orm';
import { DateTime } from 'luxon';
import { OPEN_STATUSES } from '@tt/shared';
import type { Db } from '../../db/client.js';
import { reminders, settings, tasks } from '../../db/schema.js';
import { localDayBounds, localWeekStart, quietHoursEnd } from '../../lib/time.js';
import type { AuthService } from '../auth/auth.service.js';
import type { ProjectsService } from '../projects/projects.service.js';
import type { SettingsService } from '../settings/settings.service.js';
import { toTaskDto, type TasksService } from '../tasks/tasks.service.js';
import { digestMessage, reminderMessage, weeklyMessage } from './messages.js';
import { NoChatError, type Notifier } from './notifier.js';
import { OVERDUE_NUDGE_HOURS } from './planner.js';

/** One try plus up to three retries. */
export const MAX_ATTEMPTS = 4;
/** Wait before retry n (after attempt n failed). */
export const BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000];
/** A claim older than this belongs to a process that died mid-send: release it. */
export const STALE_CLAIM_MS = 2 * 60_000;
export const WEEKLY_REVIEW = { weekday: 7, time: '19:00' }; // Sunday evening
const BATCH = 50;

export interface WorkerDeps {
  db: Db;
  auth: AuthService;
  tasks: TasksService;
  projects: ProjectsService;
  settings: SettingsService;
  notifier: Notifier;
  now?: () => Date;
  log: { info(o: object, m: string): void; warn(o: object, m: string): void; error(o: object, m: string): void };
}

export interface TickStats {
  released: number;
  sent: number;
  failed: number;
  deferred: number;
  skipped: number;
  digests: number;
  weekly: number;
}

/**
 * Polls the database (every 30 s by default). All state lives in MySQL, so a
 * restart loses nothing: unsent reminders stay unsent, and a claim left behind by
 * a crashed process is released after STALE_CLAIM_MS. Claims are atomic
 * (UPDATE ... WHERE claimed_at IS NULL), so two processes never send the same row.
 *
 * Delivery is at-least-once with a window of one network call: if the process
 * dies after Telegram accepted the message but before sent_at is written, that
 * one reminder is sent again after restart. Nothing is ever dropped.
 */
export class ReminderWorker {
  private timer: NodeJS.Timeout | null = null;
  private current: Promise<TickStats | null> | null = null;
  private readonly now: () => Date;

  constructor(private readonly d: WorkerDeps) {
    this.now = d.now ?? (() => new Date());
  }

  start(intervalMs = 30_000) {
    if (this.timer) return;
    void this.tick();
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref();
  }

  async stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.current;
  }

  /** One pass. Overlapping calls in the same process share the running pass. */
  tick(): Promise<TickStats | null> {
    this.current ??= this.run().finally(() => {
      this.current = null;
    });
    return this.current;
  }

  private async run(): Promise<TickStats | null> {
    const stats: TickStats = { released: 0, sent: 0, failed: 0, deferred: 0, skipped: 0, digests: 0, weekly: 0 };
    try {
      stats.released = await this.releaseStaleClaims();
      await this.processDue(stats);
      await this.runDigests(stats);
      if (stats.sent || stats.failed || stats.digests || stats.weekly || stats.released) {
        this.d.log.info({ ...stats }, 'reminder tick');
      }
      return stats;
    } catch (err) {
      this.d.log.error({ err }, 'reminder tick failed');
      return null;
    }
  }

  // ------------------------------------------------------------------ reminders

  async releaseStaleClaims(): Promise<number> {
    const cutoff = new Date(this.now().getTime() - STALE_CLAIM_MS);
    const [res] = await this.d.db
      .update(reminders)
      .set({ claimedAt: null })
      .where(and(isNull(reminders.sentAt), isNotNull(reminders.claimedAt), lt(reminders.claimedAt, cutoff)));
    return res.affectedRows;
  }

  /** Atomically takes a reminder. Only one caller across all processes gets true. */
  async claim(id: number): Promise<boolean> {
    const [res] = await this.d.db
      .update(reminders)
      .set({ claimedAt: this.now() })
      .where(and(eq(reminders.id, id), isNull(reminders.claimedAt), isNull(reminders.sentAt)));
    return res.affectedRows === 1;
  }

  async dueIds(): Promise<number[]> {
    const rows = await this.d.db
      .select({ id: reminders.id })
      .from(reminders)
      .where(
        and(
          lte(reminders.remindAt, this.now()),
          isNull(reminders.sentAt),
          isNull(reminders.claimedAt),
          lt(reminders.attempts, MAX_ATTEMPTS),
        ),
      )
      .orderBy(asc(reminders.remindAt), asc(reminders.id))
      .limit(BATCH);
    return rows.map((r) => r.id);
  }

  private async processDue(stats: TickStats) {
    for (const id of await this.dueIds()) {
      if (!(await this.claim(id))) continue; // another process has it
      const outcome = await this.deliver(id);
      stats[outcome]++;
    }
  }

  /** Delivers a reminder this process has claimed. */
  async deliver(id: number): Promise<'sent' | 'failed' | 'deferred' | 'skipped'> {
    const { db } = this.d;
    const now = this.now();
    const [row] = await db
      .select({ reminder: reminders, task: tasks })
      .from(reminders)
      .innerJoin(tasks, eq(tasks.id, reminders.taskId))
      .where(eq(reminders.id, id));
    if (!row) return 'skipped'; // task deleted meanwhile (cascade)
    const { reminder, task } = row;

    if (!(OPEN_STATUSES as readonly string[]).includes(task.status) || !task.dueAt) {
      await db.update(reminders).set({ sentAt: now, error: 'dilewati: task sudah ditutup' }).where(eq(reminders.id, id));
      return 'skipped';
    }

    const s = await this.d.settings.get(task.userId);
    const quietEnd = quietHoursEnd(now, s.timezone, s.quietHours);
    if (quietEnd) {
      await db.update(reminders).set({ remindAt: quietEnd, claimedAt: null }).where(eq(reminders.id, id));
      return 'deferred';
    }

    const project = task.projectId
      ? ((await this.d.projects.list(task.userId, true)).find((p) => p.id === task.projectId) ?? null)
      : null;
    const dto = toTaskDto(task);
    try {
      const channel = await this.d.notifier.deliver(task.userId, (buttons) =>
        reminderMessage(dto, reminder, project, { timezone: s.timezone, now, buttons }),
      );
      // Written right after the send, to keep the duplicate window as small as possible.
      await db
        .update(reminders)
        .set({ sentAt: this.now(), channel, error: null, attempts: reminder.attempts + 1 })
        .where(eq(reminders.id, id));
      await this.d.tasks.recordEvent(task.id, 'reminded', {
        kind: reminder.kind,
        channel,
        remindAt: reminder.remindAt.toISOString(),
      });
      return 'sent';
    } catch (err) {
      const attempts = err instanceof NoChatError ? MAX_ATTEMPTS : reminder.attempts + 1;
      const retryAt = attempts < MAX_ATTEMPTS ? new Date(now.getTime() + BACKOFF_MS[attempts - 1]!) : reminder.remindAt;
      await db
        .update(reminders)
        .set({ claimedAt: null, attempts, remindAt: retryAt, error: (err as Error).message.slice(0, 1000) })
        .where(eq(reminders.id, id));
      this.d.log.warn({ err, reminderId: id, attempts }, 'reminder delivery failed');
      return 'failed';
    }
  }

  // ------------------------------------------------------------------ digests

  private async runDigests(stats: TickStats) {
    for (const userId of await this.d.notifier.reachableUsers()) {
      try {
        if (await this.dailyDigest(userId)) stats.digests++;
        if (await this.weeklyReview(userId)) stats.weekly++;
      } catch (err) {
        this.d.log.warn({ err, userId }, 'digest failed');
      }
    }
  }

  /** Claims a once-per-day slot in settings; true if this caller won it. */
  private async claimDay(userId: number, column: 'lastDigestOn' | 'lastWeeklyOn', day: string): Promise<boolean> {
    const col = settings[column];
    const [res] = await this.d.db
      .update(settings)
      .set({ [column]: day })
      .where(and(eq(settings.userId, userId), or(isNull(col), ne(col, day))));
    return res.affectedRows === 1;
  }

  private async unclaimDay(userId: number, column: 'lastDigestOn' | 'lastWeeklyOn', day: string) {
    await this.d.db
      .update(settings)
      .set({ [column]: null })
      .where(and(eq(settings.userId, userId), eq(settings[column], day)));
  }

  async dailyDigest(userId: number): Promise<boolean> {
    const now = this.now();
    const s = await this.d.settings.get(userId);
    const local = DateTime.fromJSDate(now, { zone: s.timezone });
    if (local.toFormat('HH:mm') < s.dailyDigestTime) return false;
    if (quietHoursEnd(now, s.timezone, s.quietHours)) return false;
    const day = local.toISODate()!;
    if (!(await this.claimDay(userId, 'lastDigestOn', day))) return false;

    try {
      const { end } = localDayBounds(now, s.timezone);
      const open = [...OPEN_STATUSES];
      const [user, dueToday, overdue, inbox, projectList] = await Promise.all([
        this.d.auth.getUser(userId),
        this.d.tasks.list(userId, { status: open, dueFrom: now.toISOString(), dueTo: end.toISOString(), sort: 'due', limit: 50 }),
        this.d.tasks.list(userId, { overdue: true, sort: 'due', limit: 50 }),
        this.d.tasks.list(userId, { status: open, project: 'inbox', limit: 1 }),
        this.d.projects.list(userId, true),
      ]);
      const msg = digestMessage(
        {
          name: user?.name ?? '',
          dueToday: dueToday.items,
          overdue: overdue.items,
          inboxCount: inbox.total,
          projects: new Map(projectList.map((p) => [p.id, p])),
        },
        { timezone: s.timezone, now },
      );
      await this.d.notifier.deliver(userId, () => msg);
      return true;
    } catch (err) {
      await this.unclaimDay(userId, 'lastDigestOn', day); // try again next tick
      throw err;
    }
  }

  async weeklyReview(userId: number): Promise<boolean> {
    const now = this.now();
    const s = await this.d.settings.get(userId);
    const local = DateTime.fromJSDate(now, { zone: s.timezone });
    if (local.weekday !== WEEKLY_REVIEW.weekday || local.toFormat('HH:mm') < WEEKLY_REVIEW.time) return false;
    if (quietHoursEnd(now, s.timezone, s.quietHours)) return false;
    const day = local.toISODate()!;
    if (!(await this.claimDay(userId, 'lastWeeklyOn', day))) return false;

    try {
      const day0 = localDayBounds(now, s.timezone);
      const [counts, overdue, projectList] = await Promise.all([
        this.d.tasks.counts(userId, { dayStart: day0.start, dayEnd: day0.end, weekStart: localWeekStart(now, s.timezone) }),
        this.d.tasks.list(userId, { overdue: true, sort: 'due', limit: 50 }),
        this.d.projects.list(userId, true),
      ]);
      const lastNudge = OVERDUE_NUDGE_HOURS.at(-1)! * 3_600_000;
      const stale = overdue.items.filter((t) => now.getTime() - new Date(t.dueAt!).getTime() >= lastNudge);
      const msg = weeklyMessage(
        {
          doneCount: counts.doneThisWeek,
          openCount: counts.pending,
          overdue: overdue.items,
          stale,
          inboxCount: counts.inbox,
          projects: new Map(projectList.map((p) => [p.id, p])),
        },
        { timezone: s.timezone, now },
      );
      await this.d.notifier.deliver(userId, () => msg);
      return true;
    } catch (err) {
      await this.unclaimDay(userId, 'lastWeeklyOn', day);
      throw err;
    }
  }
}
