import { z } from 'zod';
import { PRIORITIES, TASK_STATUSES } from './enums.js';

const isValidTimezone = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

export const timezoneSchema = z.string().min(1).max(64).refine(isValidTimezone, 'Zona waktu tidak dikenal');

/** "HH:mm", 24h. */
export const clockTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Format jam harus HH:mm');

/** ISO-8601 instant with offset (e.g. 2026-12-17T08:00:00Z or +07:00). */
export const isoDateTimeSchema = z.iso.datetime({ offset: true });

export const taskStatusSchema = z.enum(TASK_STATUSES);
export const prioritySchema = z.enum(PRIORITIES);

/** Ids in JSON bodies. */
const idSchema = z.number().int().positive();
/** Ids in query strings / path params. */
const queryIdSchema = z.coerce.number().int().positive();

// ---------- auth ----------
export const loginInputSchema = z.object({
  email: z.email().max(191),
  password: z.string().min(1).max(200),
});
export type LoginInput = z.infer<typeof loginInputSchema>;

// ---------- projects ----------
export const projectColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Warna harus hex, mis. #22c55e');

export const createProjectInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  color: projectColorSchema.optional(),
});
export type CreateProjectInput = z.infer<typeof createProjectInputSchema>;

export const updateProjectInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    color: projectColorSchema,
    archived: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Tidak ada perubahan');
export type UpdateProjectInput = z.infer<typeof updateProjectInputSchema>;

export const listProjectsQuerySchema = z.object({
  includeArchived: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

// ---------- tasks ----------
export const createTaskInputSchema = z.object({
  title: z.string().trim().min(1).max(255),
  notes: z.string().max(10_000).nullish(),
  projectId: idSchema.nullish(),
  priority: prioritySchema.default('normal'),
  status: taskStatusSchema.default('todo'),
  dueAt: isoDateTimeSchema.nullish(),
});
/** Service-level input: defaults are optional so internal callers (chat) can omit them. */
export type CreateTaskInput = Omit<z.infer<typeof createTaskInputSchema>, 'priority' | 'status'> &
  Partial<Pick<z.infer<typeof createTaskInputSchema>, 'priority' | 'status'>>;

export const updateTaskInputSchema = z
  .object({
    title: z.string().trim().min(1).max(255),
    notes: z.string().max(10_000).nullable(),
    projectId: idSchema.nullable(),
    priority: prioritySchema,
    status: taskStatusSchema,
    dueAt: isoDateTimeSchema.nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Tidak ada perubahan');
export type UpdateTaskInput = z.infer<typeof updateTaskInputSchema>;

/** Free text like the chat bot: "besok jam 3 sore laporan #kerja !tinggi". */
export const quickAddInputSchema = z.object({ text: z.string().trim().min(1).max(500) });

export const changeStatusInputSchema = z.object({ status: taskStatusSchema });

/** Either an absolute time or a relative duration like "1h", "30m", "2d". */
export const snoozeInputSchema = z.union([
  z.object({ until: isoDateTimeSchema }),
  z.object({ duration: z.string().regex(/^\d{1,3}[mhd]$/, 'Durasi seperti 30m, 1h, 2d') }),
]);
export type SnoozeInput = z.infer<typeof snoozeInputSchema>;

const csv = <T extends z.ZodType>(item: T) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? v.split(',').map((x) => x.trim()).filter(Boolean) : v),
    z.array(item),
  );

export const listTasksQuerySchema = z.object({
  status: csv(taskStatusSchema).optional(),
  priority: csv(prioritySchema).optional(),
  /** A project id, or "inbox" for tasks without a project. */
  project: z.union([z.literal('inbox'), queryIdSchema]).optional(),
  dueFrom: isoDateTimeSchema.optional(),
  dueTo: isoDateTimeSchema.optional(),
  overdue: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  q: z.string().trim().min(1).max(100).optional(),
  sort: z.enum(['due', 'created', 'updated', 'priority']).default('due'),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListTasksQuery = z.infer<typeof listTasksQuerySchema>;

// ---------- settings ----------
export const reminderOffsetSchema = z.discriminatedUnion('type', [
  /** N minutes before due. */
  z.object({ type: z.literal('before'), minutes: z.number().int().min(1).max(60 * 24 * 14) }),
  /** On the day before due, at a fixed local time. */
  z.object({ type: z.literal('day_before_at'), time: clockTimeSchema }),
]);
export type ReminderOffset = z.infer<typeof reminderOffsetSchema>;

export const quietHoursSchema = z.object({ start: clockTimeSchema, end: clockTimeSchema });
export type QuietHours = z.infer<typeof quietHoursSchema>;

export const updateSettingsInputSchema = z
  .object({
    timezone: timezoneSchema,
    dailyDigestTime: clockTimeSchema,
    defaultReminderOffsets: z.array(reminderOffsetSchema).max(5),
    quietHours: quietHoursSchema.nullable(),
    autoCreateProjects: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Tidak ada perubahan');
export type UpdateSettingsInput = z.infer<typeof updateSettingsInputSchema>;
