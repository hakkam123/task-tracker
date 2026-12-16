export const TASK_STATUSES = ['todo', 'doing', 'waiting', 'done', 'cancelled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Statuses that still need attention. */
export const OPEN_STATUSES = ['todo', 'doing', 'waiting'] as const satisfies readonly TaskStatus[];

export const PRIORITIES = ['low', 'normal', 'high'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const TASK_SOURCES = ['telegram', 'whatsapp', 'web'] as const;
export type TaskSource = (typeof TASK_SOURCES)[number];

export const CHANNELS = ['telegram', 'whatsapp'] as const;
export type Channel = (typeof CHANNELS)[number];

export const TASK_EVENT_TYPES = [
  'created',
  'status_changed',
  'edited',
  'snoozed',
  'reminded',
  'done',
] as const;
export type TaskEventType = (typeof TASK_EVENT_TYPES)[number];

export const REMINDER_KINDS = ['before_due', 'overdue', 'custom'] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

export const DEFAULT_TIMEZONE = 'Asia/Jakarta';
