import { and, eq, isNull } from 'drizzle-orm';
import { DateTime } from 'luxon';
import { OPEN_STATUSES, type ReminderKind, type ReminderOffset } from '@tt/shared';
import { DEFAULT_REMINDER_OFFSETS, reminders, settings, users, type TaskRow } from '../../db/schema.js';
import type { TaskChangeListener } from '../tasks/tasks.service.js';

/** Overdue nudges: every 24 h after the due time, at most 3, then the task goes to the weekly review. */
export const OVERDUE_NUDGE_HOURS = [24, 48, 72];

export interface PlannedReminder {
  remindAt: Date;
  kind: ReminderKind;
}

/**
 * Pure planning rule (unit-tested):
 * - one reminder per offset ("1 hour before", "day before at 09:00"), skipping times already past;
 * - if none of those is still ahead but the due time is, one reminder at the due time
 *   (covers snoozes and tasks created shortly before they are due);
 * - overdue nudges at +24 h, +48 h, +72 h.
 * Closed tasks and tasks without a due date get nothing.
 */
export function planReminders(
  task: Pick<TaskRow, 'status' | 'dueAt'>,
  offsets: ReminderOffset[],
  timezone: string,
  now: Date,
): PlannedReminder[] {
  if (!task.dueAt || !(OPEN_STATUSES as readonly string[]).includes(task.status)) return [];
  const due = task.dueAt;
  const plan: PlannedReminder[] = [];

  for (const o of offsets) {
    const at =
      o.type === 'before'
        ? new Date(due.getTime() - o.minutes * 60_000)
        : (() => {
            const [h, m] = o.time.split(':').map(Number) as [number, number];
            return DateTime.fromJSDate(due, { zone: timezone }).minus({ days: 1 }).set({ hour: h, minute: m, second: 0, millisecond: 0 }).toJSDate();
          })();
    if (at > now && at < due) plan.push({ remindAt: at, kind: 'before_due' });
  }

  if (plan.length === 0 && due > now) plan.push({ remindAt: due, kind: 'custom' });

  for (const h of OVERDUE_NUDGE_HOURS) {
    const at = new Date(due.getTime() + h * 3_600_000);
    if (at > now) plan.push({ remindAt: at, kind: 'overdue' });
  }

  // Two offsets may land on the same minute: keep one.
  const seen = new Set<number>();
  return plan
    .sort((a, b) => a.remindAt.getTime() - b.remindAt.getTime())
    .filter((p) => !seen.has(p.remindAt.getTime()) && seen.add(p.remindAt.getTime()));
}

/** Keeps the reminders table in step with every task change (runs inside the task's transaction). */
export class ReminderPlanner implements TaskChangeListener {
  constructor(private readonly now: () => Date = () => new Date()) {}

  async onTaskChanged(task: TaskRow, ex: Parameters<TaskChangeListener['onTaskChanged']>[1]): Promise<void> {
    // Replace pending reminders; never touch ones already sent or being sent right now.
    await ex
      .delete(reminders)
      .where(and(eq(reminders.taskId, task.id), isNull(reminders.sentAt), isNull(reminders.claimedAt)));

    if (!task.dueAt || !(OPEN_STATUSES as readonly string[]).includes(task.status)) return;

    const [row] = await ex
      .select({ timezone: users.timezone, offsets: settings.defaultReminderOffsets })
      .from(users)
      .leftJoin(settings, eq(settings.userId, users.id))
      .where(eq(users.id, task.userId));
    const plan = planReminders(task, row?.offsets ?? DEFAULT_REMINDER_OFFSETS, row?.timezone ?? 'Asia/Jakarta', this.now());
    if (plan.length === 0) return;

    // Do not re-create a nudge that was already delivered for this due time.
    const sent = await ex
      .select({ remindAt: reminders.remindAt, kind: reminders.kind })
      .from(reminders)
      .where(eq(reminders.taskId, task.id));
    const sentKeys = new Set(sent.map((r) => `${r.kind}:${r.remindAt.getTime()}`));
    const fresh = plan.filter((p) => !sentKeys.has(`${p.kind}:${p.remindAt.getTime()}`));
    if (fresh.length === 0) return;

    await ex.insert(reminders).values(fresh.map((p) => ({ taskId: task.id, remindAt: p.remindAt, kind: p.kind })));
  }
}
