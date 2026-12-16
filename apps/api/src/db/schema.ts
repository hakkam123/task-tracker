import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  datetime,
  index,
  json,
  mysqlEnum,
  mysqlTable,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import {
  CHANNELS,
  DEFAULT_TIMEZONE,
  PRIORITIES,
  REMINDER_KINDS,
  TASK_EVENT_TYPES,
  TASK_SOURCES,
  TASK_STATUSES,
  type QuietHours,
  type ReminderOffset,
} from '@tt/shared';

/**
 * All datetimes are stored as UTC DATETIME(3). Drizzle serialises JS Dates with
 * toISOString(), so values written and read are UTC regardless of server zone.
 */
const ts = (name: string) => datetime(name, { mode: 'date', fsp: 3 });
const createdAt = () => ts('created_at').notNull().default(sql`CURRENT_TIMESTAMP(3)`);
const pk = () => bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey();
const fk = (name: string) => bigint(name, { mode: 'number', unsigned: true });

export const users = mysqlTable(
  'users',
  {
    id: pk(),
    name: varchar('name', { length: 120 }).notNull(),
    email: varchar('email', { length: 191 }).notNull(),
    passwordHash: varchar('password_hash', { length: 255 }).notNull(),
    timezone: varchar('timezone', { length: 64 }).notNull().default(DEFAULT_TIMEZONE),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('users_email_uq').on(t.email)],
);

export const sessions = mysqlTable(
  'sessions',
  {
    /** sha256(token) in hex; the raw token only lives in the cookie. */
    id: varchar('id', { length: 64 }).primaryKey(),
    userId: fk('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: ts('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('sessions_user_idx').on(t.userId), index('sessions_expires_idx').on(t.expiresAt)],
);

export const channelIdentities = mysqlTable(
  'channel_identities',
  {
    id: pk(),
    userId: fk('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channel: mysqlEnum('channel', CHANNELS).notNull(),
    externalId: varchar('external_id', { length: 128 }).notNull(),
    verifiedAt: ts('verified_at'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('channel_identities_channel_ext_uq').on(t.channel, t.externalId)],
);

/** One-time 6-digit codes shown in the web app to link a chat account. */
export const pairingCodes = mysqlTable(
  'pairing_codes',
  {
    id: pk(),
    userId: fk('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channel: mysqlEnum('channel', CHANNELS).notNull(),
    /** sha256 of the code. */
    codeHash: varchar('code_hash', { length: 64 }).notNull(),
    expiresAt: ts('expires_at').notNull(),
    usedAt: ts('used_at'),
    createdAt: createdAt(),
  },
  (t) => [index('pairing_codes_hash_idx').on(t.codeHash)],
);

export const projects = mysqlTable(
  'projects',
  {
    id: pk(),
    userId: fk('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 80 }).notNull(),
    color: varchar('color', { length: 7 }).notNull().default('#22c55e'),
    archivedAt: ts('archived_at'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('projects_user_name_uq').on(t.userId, t.name)],
);

export const tasks = mysqlTable(
  'tasks',
  {
    id: pk(),
    userId: fk('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** null = Inbox */
    projectId: fk('project_id').references(() => projects.id, { onDelete: 'set null' }),
    title: varchar('title', { length: 255 }).notNull(),
    notes: text('notes'),
    priority: mysqlEnum('priority', PRIORITIES).notNull().default('normal'),
    status: mysqlEnum('status', TASK_STATUSES).notNull().default('todo'),
    dueAt: ts('due_at'),
    source: mysqlEnum('source', TASK_SOURCES).notNull().default('web'),
    /** Phase 2 (recurring tasks). */
    recurrenceRule: varchar('recurrence_rule', { length: 255 }),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    completedAt: ts('completed_at'),
  },
  (t) => [
    index('tasks_user_status_due_idx').on(t.userId, t.status, t.dueAt),
    index('tasks_project_idx').on(t.projectId),
  ],
);

export const taskEvents = mysqlTable(
  'task_events',
  {
    id: pk(),
    taskId: fk('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    type: mysqlEnum('type', TASK_EVENT_TYPES).notNull(),
    payload: json('payload').$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('task_events_task_idx').on(t.taskId, t.createdAt)],
);

export const reminders = mysqlTable(
  'reminders',
  {
    id: pk(),
    taskId: fk('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    remindAt: ts('remind_at').notNull(),
    kind: mysqlEnum('kind', REMINDER_KINDS).notNull(),
    channel: mysqlEnum('channel', CHANNELS).notNull().default('telegram'),
    claimedAt: ts('claimed_at'),
    sentAt: ts('sent_at'),
    attempts: bigint('attempts', { mode: 'number', unsigned: true }).notNull().default(0),
    error: text('error'),
    createdAt: createdAt(),
  },
  (t) => [index('reminders_sent_remind_idx').on(t.sentAt, t.remindAt), index('reminders_task_idx').on(t.taskId)],
);

export const DEFAULT_REMINDER_OFFSETS: ReminderOffset[] = [
  { type: 'day_before_at', time: '09:00' },
  { type: 'before', minutes: 60 },
];

export const settings = mysqlTable('settings', {
  userId: fk('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  dailyDigestTime: varchar('daily_digest_time', { length: 5 }).notNull().default('07:00'),
  defaultReminderOffsets: json('default_reminder_offsets').$type<ReminderOffset[]>().notNull(),
  quietHours: json('quiet_hours').$type<QuietHours | null>(),
  /** What to do with an unknown "#project" from chat: create it, or ask first. */
  autoCreateProjects: boolean('auto_create_projects').notNull().default(true),
  /** Local date (yyyy-MM-dd) of the last daily digest; claimed atomically so it is sent once per day. */
  lastDigestOn: varchar('last_digest_on', { length: 10 }),
  /** Local date of the last weekly review. */
  lastWeeklyOn: varchar('last_weekly_on', { length: 10 }),
});

export type UserRow = typeof users.$inferSelect;
export type ProjectRow = typeof projects.$inferSelect;
export type TaskRow = typeof tasks.$inferSelect;
export type TaskEventRow = typeof taskEvents.$inferSelect;
export type SettingsRow = typeof settings.$inferSelect;
export type ReminderRow = typeof reminders.$inferSelect;
