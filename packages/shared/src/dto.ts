import type { Priority, TaskEventType, TaskSource, TaskStatus } from './enums.js';
import type { QuietHours, ReminderOffset } from './schemas.js';

/** All timestamps are ISO-8601 UTC strings. */
export interface UserDto {
  id: number;
  name: string;
  email: string;
  timezone: string;
}

export interface ProjectDto {
  id: number;
  name: string;
  color: string;
  archivedAt: string | null;
  taskCount: number;
  doneCount: number;
}

export interface TaskDto {
  id: number;
  projectId: number | null;
  title: string;
  notes: string | null;
  priority: Priority;
  status: TaskStatus;
  dueAt: string | null;
  source: TaskSource;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface TaskEventDto {
  id: number;
  taskId: number;
  type: TaskEventType;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface SettingsDto {
  timezone: string;
  dailyDigestTime: string;
  defaultReminderOffsets: ReminderOffset[];
  quietHours: QuietHours | null;
  autoCreateProjects: boolean;
}

export interface DashboardSummaryDto {
  /** The user's current local date, yyyy-MM-dd. */
  today: string;
  timezone: string;
  counts: {
    pending: number;
    dueToday: number;
    overdue: number;
    inbox: number;
    doneThisWeek: number;
  };
  upcoming: TaskDto[];
}

export interface Paginated<T> {
  items: T[];
  total: number;
}

export interface ApiError {
  error: string;
  message: string;
  details?: unknown;
}
