import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateProjectInput,
  CreateTaskInput,
  DashboardSummaryDto,
  Paginated,
  ProjectDto,
  SettingsDto,
  SnoozeInput,
  TaskDto,
  TaskEventDto,
  TaskStatus,
  UpdateProjectInput,
  UpdateSettingsInput,
  UpdateTaskInput,
  UserDto,
} from '@tt/shared';
import { api, clearApiCache, qs } from './api';
import { mascot } from './mascot';

export interface TaskFilters {
  status?: string[];
  priority?: string[];
  project?: string; // id or "inbox"
  dueFrom?: string;
  dueTo?: string;
  overdue?: boolean;
  q?: string;
  sort?: 'due' | 'created' | 'updated' | 'priority';
  limit?: number;
  offset?: number;
}

export interface ChannelIdentity {
  id: number;
  channel: 'telegram' | 'whatsapp';
  externalId: string;
  verifiedAt: string | null;
}

/**
 * Chat (Telegram) writes to the same database; polling keeps the web in step
 * without a websocket. Focus refetch makes it feel instant when switching back.
 */
const LIVE = { refetchInterval: 20_000, refetchOnWindowFocus: true } as const;

export const keys = {
  me: ['me'] as const,
  summary: ['summary'] as const,
  tasks: (f: TaskFilters) => ['tasks', f] as const,
  projects: (archived: boolean) => ['projects', archived] as const,
  settings: ['settings'] as const,
  channels: ['channels'] as const,
  events: (id: number) => ['events', id] as const,
};

export const useMe = () =>
  useQuery({ queryKey: keys.me, queryFn: () => api<{ user: UserDto }>('/auth/me').then((r) => r.user), retry: false });

export const useSummary = () =>
  useQuery({ queryKey: keys.summary, queryFn: () => api<DashboardSummaryDto>('/dashboard/summary'), ...LIVE });

export const useTasks = (f: TaskFilters) =>
  useQuery({
    queryKey: keys.tasks(f),
    queryFn: () => api<Paginated<TaskDto>>(`/tasks${qs({ ...f })}`),
    placeholderData: (prev) => prev,
    ...LIVE,
  });

export const useTask = (id: number | null) =>
  useQuery({
    queryKey: ['tasks', 'one', id],
    queryFn: () => api<TaskDto>(`/tasks/${id}`),
    enabled: id !== null,
    ...LIVE,
  });

export const useProjects = (includeArchived = false) =>
  useQuery({
    queryKey: keys.projects(includeArchived),
    queryFn: () => api<{ items: ProjectDto[] }>(`/projects${qs({ includeArchived })}`).then((r) => r.items),
    ...LIVE,
  });

export const useSettings = () => useQuery({ queryKey: keys.settings, queryFn: () => api<SettingsDto>('/settings') });

export const useChannels = (poll = false) =>
  useQuery({
    queryKey: keys.channels,
    queryFn: () => api<{ items: ChannelIdentity[] }>('/channels').then((r) => r.items),
    refetchInterval: poll ? 3000 : false,
  });

export const useTaskEvents = (id: number | null) =>
  useQuery({
    queryKey: keys.events(id ?? 0),
    queryFn: () => api<{ items: TaskEventDto[] }>(`/tasks/${id}/events`).then((r) => r.items),
    enabled: id !== null,
    ...LIVE,
  });

/** Everything that can change after a task mutation. */
function useInvalidateTasks() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['tasks'] }),
      qc.invalidateQueries({ queryKey: keys.summary }),
      qc.invalidateQueries({ queryKey: ['projects'] }),
      qc.invalidateQueries({ queryKey: ['events'] }),
    ]);
}

export function useTaskMutations() {
  const invalidate = useInvalidateTasks();
  const opts = { onSettled: invalidate };
  return {
    quickAdd: useMutation({
      mutationFn: (text: string) =>
        api<{ task: TaskDto; projectCreated: boolean }>('/tasks/quick', { method: 'POST', body: { text } }),
      ...opts,
    }),
    create: useMutation({
      mutationFn: (input: CreateTaskInput) => api<TaskDto>('/tasks', { method: 'POST', body: input }),
      ...opts,
    }),
    update: useMutation({
      mutationFn: ({ id, patch }: { id: number; patch: UpdateTaskInput }) =>
        api<TaskDto>(`/tasks/${id}`, { method: 'PATCH', body: patch }),
      onSuccess: (_t, v) => v.patch.status === 'done' && mascot.react('celebrate', 2600),
      ...opts,
    }),
    setStatus: useMutation({
      mutationFn: ({ id, status }: { id: number; status: TaskStatus }) =>
        api<TaskDto>(`/tasks/${id}/status`, { method: 'POST', body: { status } }),
      // Azrael celebrates wherever he is on screen.
      onSuccess: (_t, v) => v.status === 'done' && mascot.react('celebrate', 2600),
      ...opts,
    }),
    snooze: useMutation({
      mutationFn: ({ id, input }: { id: number; input: SnoozeInput }) =>
        api<TaskDto>(`/tasks/${id}/snooze`, { method: 'POST', body: input }),
      ...opts,
    }),
    remove: useMutation({
      mutationFn: (id: number) => api<void>(`/tasks/${id}`, { method: 'DELETE' }),
      ...opts,
    }),
  };
}

export function useProjectMutations() {
  const invalidate = useInvalidateTasks();
  const opts = { onSettled: invalidate };
  return {
    create: useMutation({
      mutationFn: (input: CreateProjectInput) => api<ProjectDto>('/projects', { method: 'POST', body: input }),
      ...opts,
    }),
    update: useMutation({
      mutationFn: ({ id, patch }: { id: number; patch: UpdateProjectInput }) =>
        api<ProjectDto>(`/projects/${id}`, { method: 'PATCH', body: patch }),
      ...opts,
    }),
    remove: useMutation({
      mutationFn: (id: number) => api<void>(`/projects/${id}`, { method: 'DELETE' }),
      ...opts,
    }),
  };
}

export function useSettingsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: UpdateSettingsInput) => api<SettingsDto>('/settings', { method: 'PATCH', body: patch }),
    onSuccess: (data) => {
      qc.setQueryData(keys.settings, data);
      void qc.invalidateQueries({ queryKey: keys.me });
      void qc.invalidateQueries({ queryKey: keys.summary });
    },
  });
}

export function useChannelMutations() {
  const qc = useQueryClient();
  return {
    pair: useMutation({
      mutationFn: (channel: 'telegram' | 'whatsapp') =>
        api<{ code: string; expiresAt: string }>('/channels/pair', { method: 'POST', body: { channel } }),
    }),
    unlink: useMutation({
      mutationFn: (id: number) => api<void>(`/channels/${id}`, { method: 'DELETE' }),
      onSettled: () => qc.invalidateQueries({ queryKey: keys.channels }),
    }),
  };
}

export function useAuthMutations() {
  const qc = useQueryClient();
  return {
    login: useMutation({
      mutationFn: (input: { email: string; password: string }) =>
        api<{ user: UserDto }>('/auth/login', { method: 'POST', body: input }),
      onSuccess: (r) => qc.setQueryData(keys.me, r.user),
    }),
    logout: useMutation({
      mutationFn: () => api<{ ok: true }>('/auth/logout', { method: 'POST' }),
      onSettled: () => {
        qc.clear();
        void clearApiCache();
      },
    }),
  };
}
