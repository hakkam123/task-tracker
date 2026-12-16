import {
  AlarmClock,
  Bell,
  Check,
  CheckCircle2,
  CircleDot,
  Clock,
  History,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { parseSnooze, parseTaskText, PRIORITIES, TASK_STATUSES, type ProjectDto, type TaskDto, type TaskEventDto } from '@tt/shared';
import {
  describeEvent,
  formatDateTime,
  formatDue,
  fromLocalInput,
  isOpen,
  isOverdue,
  PRIORITY_LABEL,
  relativeTime,
  STATUS_LABEL,
  toLocalInput,
} from '@/lib/format';
import { useTask, useTaskEvents, useTaskMutations } from '@/lib/queries';
import { useToast } from './toast';
import { Button, cx, Drawer, Field, IconButton, Input, Menu, MenuItem, PriorityBadge, ProjectChip, Select, StatusBadge } from './ui';

// ------------------------------------------------------------------ actions

export function useTaskActions(tz: string) {
  const m = useTaskMutations();
  const toast = useToast();
  return {
    pending: m.setStatus.isPending || m.snooze.isPending,
    done: (t: TaskDto) =>
      m.setStatus.mutate({ id: t.id, status: 'done' }, { onSuccess: () => toast.success(`"${t.title}" selesai. Mantap!`), onError: toast.error }),
    doing: (t: TaskDto) =>
      m.setStatus.mutate({ id: t.id, status: 'doing' }, { onSuccess: () => toast.success('Sedang dikerjakan'), onError: toast.error }),
    reopen: (t: TaskDto) =>
      m.setStatus.mutate({ id: t.id, status: 'todo' }, { onSuccess: () => toast.info('Task dibuka lagi'), onError: toast.error }),
    snooze: (t: TaskDto, arg: string) => {
      const until = parseSnooze(arg, { now: new Date(), timezone: tz });
      if (!until) return toast.error('Waktu snooze tidak dikenal');
      m.snooze.mutate(
        { id: t.id, input: { until: until.toISOString() } },
        { onSuccess: () => toast.success(`Ditunda ke ${formatDue(until.toISOString(), tz)}`), onError: toast.error },
      );
    },
    remove: (t: TaskDto, after?: () => void) =>
      m.remove.mutate(t.id, {
        onSuccess: () => {
          toast.info(`"${t.title}" dihapus`);
          after?.();
        },
        onError: toast.error,
      }),
  };
}

const SNOOZE_OPTIONS = [
  { arg: '1h', label: '1 jam' },
  { arg: '3h', label: '3 jam' },
  { arg: 'jam 19', label: 'Jam 19:00' },
  { arg: 'besok', label: 'Besok 09:00' },
  { arg: 'senin depan', label: 'Senin depan' },
];

export function TaskQuickActions({ task, tz }: { task: TaskDto; tz: string }) {
  const a = useTaskActions(tz);
  if (!isOpen(task)) {
    return (
      <IconButton label="Buka lagi" onClick={() => a.reopen(task)}>
        <RotateCcw className="size-4" />
      </IconButton>
    );
  }
  return (
    <div className="flex items-center justify-end gap-0.5">
      <IconButton label="Tandai selesai" tone="success" onClick={() => a.done(task)} disabled={a.pending}>
        <CheckCircle2 className="size-[18px]" />
      </IconButton>
      {task.status !== 'doing' && (
        <IconButton label="Kerjakan" tone="info" onClick={() => a.doing(task)} disabled={a.pending}>
          <Play className="size-[18px]" />
        </IconButton>
      )}
      <Menu
        trigger={(p) => (
          <IconButton label="Tunda" tone="warn" {...p}>
            <AlarmClock className="size-[18px]" />
          </IconButton>
        )}
      >
        {(close) =>
          SNOOZE_OPTIONS.map((o) => (
            <MenuItem
              key={o.arg}
              icon={<Clock className="size-4 text-muted" />}
              onClick={() => {
                close();
                a.snooze(task, o.arg);
              }}
            >
              {o.label}
            </MenuItem>
          ))
        }
      </Menu>
    </div>
  );
}

// ------------------------------------------------------------------ due label

export function DueLabel({ task, tz }: { task: TaskDto; tz: string }) {
  if (!task.dueAt) return <span className="text-sm text-muted">—</span>;
  const overdue = isOverdue(task);
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap text-sm font-medium', overdue ? 'text-red-600 dark:text-red-400' : 'text-fg')}>
      {overdue && <Bell className="size-3.5" aria-hidden />}
      {formatDue(task.dueAt, tz)}
      {overdue && <span className="sr-only">(lewat tenggat)</span>}
    </span>
  );
}

// ------------------------------------------------------------------ table

export function TaskTable({
  tasks,
  projects,
  tz,
  onOpen,
  showProject = true,
  empty,
}: {
  tasks: TaskDto[];
  projects: Map<number, ProjectDto>;
  tz: string;
  onOpen: (t: TaskDto) => void;
  showProject?: boolean;
  empty: ReactNode;
}) {
  if (tasks.length === 0) return <>{empty}</>;
  return (
    <>
      {/* Desktop table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left">
          <thead>
            <tr className="border-y border-line bg-surface-2/60 text-xs font-semibold uppercase tracking-wider text-muted">
              <th scope="col" className="w-full min-w-56 px-6 py-3">Judul</th>
              {showProject && <th scope="col" className="px-3 py-3">Project</th>}
              <th scope="col" className="px-3 py-3">Status</th>
              <th scope="col" className="px-3 py-3">Tenggat</th>
              <th scope="col" className="px-3 py-3">Prioritas</th>
              <th scope="col" className="px-6 py-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {tasks.map((t) => {
              const p = t.projectId ? projects.get(t.projectId) : undefined;
              return (
                <tr key={t.id} className="group transition-colors hover:bg-surface-2/50">
                  <td className="min-w-56 px-6 py-3.5">
                    <button
                      type="button"
                      onClick={() => onOpen(t)}
                      className={cx(
                        'cursor-pointer text-left font-medium text-fg hover:text-brand-700 hover:underline dark:hover:text-brand-300',
                        !isOpen(t) && 'text-muted line-through',
                      )}
                    >
                      {t.title}
                    </button>
                    <span className="ml-2 text-xs text-muted">#{t.id}</span>
                  </td>
                  {showProject && (
                    <td className="whitespace-nowrap px-3 py-3.5">{p ? <ProjectChip name={p.name} color={p.color} /> : <span className="text-sm text-muted">Inbox</span>}</td>
                  )}
                  <td className="whitespace-nowrap px-3 py-3.5">
                    <StatusBadge status={t.status} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-3.5">
                    <DueLabel task={t} tz={tz} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-3.5">
                    <PriorityBadge priority={t.priority} />
                  </td>
                  <td className="whitespace-nowrap px-6 py-2">
                    <TaskQuickActions task={t} tz={tz} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <ul className="divide-y divide-line border-t border-line md:hidden">
        {tasks.map((t) => {
          const p = t.projectId ? projects.get(t.projectId) : undefined;
          return (
            <li key={t.id} className="px-5 py-4">
              <div className="flex items-start justify-between gap-3">
                <button type="button" onClick={() => onOpen(t)} className="cursor-pointer text-left font-medium text-fg">
                  {t.title} <span className="text-xs text-muted">#{t.id}</span>
                </button>
                <PriorityBadge priority={t.priority} />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <StatusBadge status={t.status} />
                <DueLabel task={t} tz={tz} />
                {showProject && p && <ProjectChip name={p.name} color={p.color} />}
              </div>
              <div className="mt-2 -mr-2">
                <TaskQuickActions task={t} tz={tz} />
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

// ------------------------------------------------------------------ quick add

export function QuickAdd({ tz, projects }: { tz: string; projects: ProjectDto[] }) {
  const [text, setText] = useState('');
  const { quickAdd } = useTaskMutations();
  const toast = useToast();

  // Same parser as the bot, so what you see is what gets saved.
  const preview = useMemo(() => (text.trim() ? parseTaskText(text, { now: new Date(), timezone: tz }) : null), [text, tz]);
  const projectExists = (name: string) => projects.some((p) => p.name.toLowerCase() === name.toLowerCase());

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    quickAdd.mutate(text, {
      onSuccess: ({ task, projectCreated }) => {
        setText('');
        toast.success(`Task #${task.id} dicatat${projectCreated ? ' (project baru dibuat)' : ''}`);
      },
      onError: toast.error,
    });
  };

  return (
    <form onSubmit={submit} className="rounded-2xl border border-line bg-surface p-3 sm:p-4">
      <label htmlFor="quick-add" className="sr-only">
        Tambah task cepat
      </label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Sparkles className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-500" aria-hidden />
          <Input
            id="quick-add"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="besok jam 3 sore kirim laporan #kerja !tinggi"
            className="pl-10"
            autoComplete="off"
          />
        </div>
        <Button type="submit" loading={quickAdd.isPending} icon={<Plus className="size-4" />} disabled={!text.trim() || (preview !== null && !preview.ok)}>
          <span className="hidden sm:inline">Tambah</span>
        </Button>
      </div>
      <div className="mt-2 min-h-6 px-1 text-xs" aria-live="polite">
        {preview === null ? (
          <span className="text-muted">Tulis seperti chat ke bot: waktu, #project, dan !prioritas akan dikenali otomatis.</span>
        ) : preview.ok ? (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted">
            <span className="font-semibold text-fg">{preview.title}</span>
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3.5" aria-hidden />
              {preview.dueAt ? formatDue(preview.dueAt.toISOString(), tz) : 'Tanpa tenggat'}
            </span>
            <span>
              {preview.project ? `#${preview.project}${projectExists(preview.project) ? '' : ' (baru)'}` : 'Inbox'}
            </span>
            {preview.priority && preview.priority !== 'normal' && <span>Prioritas {PRIORITY_LABEL[preview.priority].toLowerCase()}</span>}
          </span>
        ) : (
          <span className="text-amber-700 dark:text-amber-400">{preview.message}</span>
        )}
      </div>
    </form>
  );
}

// ------------------------------------------------------------------ detail drawer

const EVENT_ICON: Record<TaskEventDto['type'], ReactNode> = {
  created: <Plus className="size-3.5" />,
  edited: <Pencil className="size-3.5" />,
  status_changed: <CircleDot className="size-3.5" />,
  done: <Check className="size-3.5" />,
  snoozed: <AlarmClock className="size-3.5" />,
  reminded: <Bell className="size-3.5" />,
};

export function TaskDrawer({
  taskId,
  projects,
  tz,
  onClose,
}: {
  taskId: number | null;
  projects: ProjectDto[];
  tz: string;
  onClose: () => void;
}) {
  // Always the live row: edits from Telegram show up here too.
  const { data: task } = useTask(taskId);
  const { update } = useTaskMutations();
  const actions = useTaskActions(tz);
  const toast = useToast();
  const events = useTaskEvents(task?.id ?? null);
  const [form, setForm] = useState({ title: '', notes: '', projectId: '', priority: 'normal', status: 'todo', due: '' });
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!task) return;
    setForm({
      title: task.title,
      notes: task.notes ?? '',
      projectId: task.projectId ? String(task.projectId) : '',
      priority: task.priority,
      status: task.status,
      due: toLocalInput(task.dueAt, tz),
    });
    setConfirmDelete(false);
    // Reset only when a different task opens or the task changed on the server.
  }, [task?.id, task?.updatedAt, tz]);

  if (taskId === null || !task) return null;

  const save = (e: FormEvent) => {
    e.preventDefault();
    update.mutate(
      {
        id: task.id,
        patch: {
          title: form.title,
          notes: form.notes || null,
          projectId: form.projectId ? Number(form.projectId) : null,
          priority: form.priority as TaskDto['priority'],
          status: form.status as TaskDto['status'],
          dueAt: fromLocalInput(form.due, tz),
        },
      },
      { onSuccess: () => toast.success('Perubahan disimpan'), onError: toast.error },
    );
  };

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <Drawer open onClose={onClose} title={`Task #${task.id}`}>
      <div className="flex items-center justify-between border-b border-line px-6 py-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">Task #{task.id}</p>
          <p className="text-xs text-muted">Dibuat {relativeTime(task.createdAt)} · {formatDateTime(task.createdAt, tz)}</p>
        </div>
        <IconButton label="Tutup" onClick={onClose}>
          <X className="size-5" />
        </IconButton>
      </div>

      <form onSubmit={save} className="space-y-4 px-6 py-5">
        <Field label="Judul">{(id) => <Input id={id} value={form.title} onChange={set('title')} required maxLength={255} />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Status">
            {(id) => (
              <Select id={id} value={form.status} onChange={set('status')}>
                {TASK_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Prioritas">
            {(id) => (
              <Select id={id} value={form.priority} onChange={set('priority')}>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_LABEL[p]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Project">
            {(id) => (
              <Select id={id} value={form.projectId} onChange={set('projectId')}>
                <option value="">Inbox</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={`Tenggat (${tz.split('/')[1] ?? tz})`}>
            {(id) => <Input id={id} type="datetime-local" value={form.due} onChange={set('due')} />}
          </Field>
        </div>
        <Field label="Catatan">
          {(id) => (
            <textarea
              id={id}
              value={form.notes}
              onChange={set('notes')}
              rows={4}
              className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm text-fg focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
              placeholder="Detail, link, dsb."
            />
          )}
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" loading={update.isPending}>
            Simpan
          </Button>
          {isOpen(task) && (
            <Button type="button" variant="secondary" icon={<CheckCircle2 className="size-4 text-emerald-600" />} onClick={() => actions.done(task)}>
              Selesai
            </Button>
          )}
          <div className="ml-auto">
            {confirmDelete ? (
              <span className="flex items-center gap-2">
                <span className="text-sm text-muted">Yakin?</span>
                <Button type="button" size="sm" variant="danger" onClick={() => actions.remove(task, onClose)}>
                  Hapus
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                  Batal
                </Button>
              </span>
            ) : (
              <IconButton label="Hapus task" tone="danger" onClick={() => setConfirmDelete(true)}>
                <Trash2 className="size-4" />
              </IconButton>
            )}
          </div>
        </div>
      </form>

      <section className="border-t border-line px-6 py-5" aria-labelledby="history-h">
        <h3 id="history-h" className="mb-4 flex items-center gap-2 text-sm font-semibold text-fg">
          <History className="size-4 text-brand-600" aria-hidden /> Riwayat
        </h3>
        {events.isLoading ? (
          <p className="text-sm text-muted">Memuat…</p>
        ) : (
          <ol className="relative space-y-4 border-l border-line pl-6">
            {[...(events.data ?? [])].reverse().map((e) => (
              <li key={e.id} className="relative">
                <span className="absolute top-0.5 -left-[35px] flex size-6 items-center justify-center rounded-full border border-line bg-surface text-brand-600 dark:text-brand-300">
                  {EVENT_ICON[e.type]}
                </span>
                <p className="text-sm text-fg">{describeEvent(e, tz)}</p>
                <p className="text-xs text-muted">
                  <time dateTime={e.createdAt}>{formatDateTime(e.createdAt, tz)}</time> · {relativeTime(e.createdAt)}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </Drawer>
  );
}
