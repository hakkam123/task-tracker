import { AlarmClock, Bell, Check, Clock, CornerDownLeft, History, Pencil, Play, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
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
import { mascot } from '@/lib/mascot';
import { useOnline } from '@/lib/online';
import { useTask, useTaskEvents, useTaskMutations } from '@/lib/queries';
import { useToast } from './toast';
import { Button, cx, Drawer, Field, IconButton, Input, Menu, MenuItem, PriorityBadge, ProjectChip, Select, StatusBadge, textareaClass } from './ui';

// ------------------------------------------------------------------ actions

export function useTaskActions(tz: string) {
  const m = useTaskMutations();
  const toast = useToast();
  return {
    pending: m.setStatus.isPending || m.snooze.isPending,
    done: (t: TaskDto) =>
      m.setStatus.mutate({ id: t.id, status: 'done' }, { onSuccess: () => toast.success(`"${t.title}" selesai. Mantap!`), onError: toast.error }),
    doing: (t: TaskDto) => m.setStatus.mutate({ id: t.id, status: 'doing' }, { onSuccess: () => toast.success('Gas, sedang dikerjakan'), onError: toast.error }),
    reopen: (t: TaskDto) => m.setStatus.mutate({ id: t.id, status: 'todo' }, { onSuccess: () => toast.info('Task dibuka lagi'), onError: toast.error }),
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
  { arg: '1h', label: '1 jam lagi' },
  { arg: '3h', label: '3 jam lagi' },
  { arg: 'jam 19', label: 'Jam 19:00' },
  { arg: 'besok', label: 'Besok 09:00' },
  { arg: 'senin depan', label: 'Senin depan' },
];

/** The big round checkbox: one tap and it's done (and Azrael celebrates). */
export function CheckButton({ task, tz }: { task: TaskDto; tz: string }) {
  const a = useTaskActions(tz);
  const done = task.status === 'done';
  return (
    <button
      type="button"
      onClick={() => (isOpen(task) ? a.done(task) : a.reopen(task))}
      disabled={a.pending}
      aria-label={isOpen(task) ? `Tandai selesai: ${task.title}` : `Buka lagi: ${task.title}`}
      title={isOpen(task) ? 'Tandai selesai' : 'Buka lagi'}
      className={cx(
        'group/check flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border-2 border-ink transition-[background-color,transform] duration-150 hover:scale-110 active:scale-95 disabled:opacity-50',
        done ? 'bg-mint text-on-accent' : 'bg-surface hover:bg-mint',
      )}
    >
      <Check
        className={cx('size-4 stroke-[3.5] text-on-accent transition-opacity', done ? 'opacity-100' : 'opacity-0 group-hover/check:opacity-100')}
        aria-hidden
      />
    </button>
  );
}

export function TaskQuickActions({ task, tz }: { task: TaskDto; tz: string }) {
  const a = useTaskActions(tz);
  if (!isOpen(task)) return null;
  return (
    <div className="flex items-center justify-end gap-0.5">
      {task.status !== 'doing' && (
        <IconButton label="Kerjakan sekarang" tone="info" onClick={() => a.doing(task)} disabled={a.pending}>
          <Play className="size-4" />
        </IconButton>
      )}
      <Menu
        trigger={(p) => (
          <IconButton label="Tunda" tone="warn" {...p}>
            <AlarmClock className="size-4" />
          </IconButton>
        )}
      >
        {(close) =>
          SNOOZE_OPTIONS.map((o) => (
            <MenuItem
              key={o.arg}
              icon={<Clock className="size-4" />}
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

export function DueLabel({ task, tz, className }: { task: TaskDto; tz: string; className?: string }) {
  if (!task.dueAt) return <span className={cx('text-sm text-muted', className)}>tanpa tenggat</span>;
  if (isOverdue(task))
    return (
      <span
        className={cx(
          'inline-flex items-center gap-1 rounded-lg border-2 border-ink bg-tomato px-2 py-px text-xs font-bold whitespace-nowrap text-on-accent',
          className,
        )}
      >
        <Bell className="size-3.5" aria-hidden />
        {formatDue(task.dueAt, tz)}
        <span className="sr-only">(lewat tenggat)</span>
      </span>
    );
  return <span className={cx('text-sm font-semibold whitespace-nowrap tabular-nums text-fg', className)}>{formatDue(task.dueAt, tz)}</span>;
}

// ------------------------------------------------------------------ list

export function TaskList({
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
    <ul className="divide-y-2 divide-dashed divide-ink/15">
      {tasks.map((t) => {
        const p = t.projectId ? projects.get(t.projectId) : undefined;
        const open = isOpen(t);
        return (
          <li key={t.id} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2/60 sm:gap-4 sm:px-6">
            <CheckButton task={t} tz={tz} />
            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => onOpen(t)}
                className={cx(
                  'cursor-pointer text-left text-[15px] leading-snug font-bold underline-offset-4 hover:underline',
                  open ? 'text-fg' : 'text-muted line-through',
                )}
              >
                {t.title}
              </button>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                {showProject && (p ? <ProjectChip name={p.name} color={p.color} /> : <span className="text-xs font-semibold text-muted">Inbox</span>)}
                {(t.status === 'doing' || t.status === 'waiting' || t.status === 'cancelled') && <StatusBadge status={t.status} />}
                {t.priority === 'high' && <PriorityBadge priority="high" />}
                <span className="sm:hidden">
                  <DueLabel task={t} tz={tz} />
                </span>
                <span className="text-xs text-muted">#{t.id}</span>
              </div>
            </div>
            <span className="hidden shrink-0 sm:block">
              <DueLabel task={t} tz={tz} />
            </span>
            <div className="w-[76px] shrink-0">
              <TaskQuickActions task={t} tz={tz} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// ------------------------------------------------------------------ quick add

export function QuickAdd({ tz, projects, variant = 'card' }: { tz: string; projects: ProjectDto[]; variant?: 'card' | 'hero' }) {
  const [text, setText] = useState('');
  const { quickAdd } = useTaskMutations();
  const toast = useToast();
  const online = useOnline();

  // Same parser as the bot, so what you see is what gets saved.
  const projectNames = useMemo(() => projects.map((p) => p.name), [projects]);
  const preview = useMemo(
    () => (text.trim() ? parseTaskText(text, { now: new Date(), timezone: tz, knownProjects: projectNames }) : null),
    [text, tz, projectNames],
  );
  const projectExists = (name: string) => projects.some((p) => p.name.toLowerCase() === name.toLowerCase());

  // Azrael leans in while you type and scratches his head when the text doesn't parse.
  const confusedFor = useRef('');
  useEffect(() => {
    if (!preview || preview.ok || confusedFor.current === preview.message) return;
    const t = setTimeout(() => {
      confusedFor.current = preview.message;
      mascot.react('confused', 2600);
    }, 700);
    return () => clearTimeout(t);
  }, [preview]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    quickAdd.mutate(text, {
      onSuccess: ({ task, projectCreated }) => {
        setText('');
        mascot.react('hello', 1800);
        toast.success(`Task #${task.id} dicatat${projectCreated ? ' (project baru dibuat)' : ''}`);
      },
      onError: (err) => {
        mascot.react('confused', 2600);
        toast.error(err);
      },
    });
  };

  const hero = variant === 'hero';
  return (
    <form onSubmit={submit} className={cx(!hero && 'sticker p-3 sm:p-4')}>
      <label htmlFor="quick-add" className={hero ? 'mb-2 block text-sm font-extrabold text-on-accent' : 'sr-only'}>
        Tambah task cepat
      </label>
      <div className="flex gap-2">
        <Input
          id="quick-add"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            mascot.react('curious', 1400);
          }}
          placeholder="besok jam 3 sore kirim laporan #kerja !tinggi"
          className={cx(hero && 'h-13 text-base')}
          autoComplete="off"
          disabled={!online}
        />
        <Button
          type="submit"
          variant={hero ? 'secondary' : 'primary'}
          loading={quickAdd.isPending}
          icon={<CornerDownLeft className="size-4" />}
          disabled={!online || !text.trim() || (preview !== null && !preview.ok)}
          className={cx(hero && 'h-13')}
        >
          <span className="hidden sm:inline">Catat</span>
        </Button>
      </div>
      <div className={cx('mt-2 min-h-6 px-1 text-sm', hero ? 'text-on-accent' : 'text-muted')} aria-live="polite">
        {!online ? (
          <span className="font-semibold">Offline: tambah task dari Telegram dulu, atau tunggu sampai tersambung.</span>
        ) : preview === null ? (
          <span className={cx(hero && 'opacity-80')}>Tulis seperti chat ke bot: waktu, #project, dan !prioritas dikenali otomatis.</span>
        ) : preview.ok ? (
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-extrabold">{preview.title}</span>
            <span className="inline-flex items-center gap-1 rounded-md bg-white/85 px-1.5 font-semibold text-on-accent">
              <Clock className="size-3.5" aria-hidden />
              {preview.dueAt ? formatDue(preview.dueAt.toISOString(), tz) : 'Tanpa tenggat'}
            </span>
            <span className="rounded-md bg-white/85 px-1.5 font-semibold text-on-accent">
              {preview.project ? `#${preview.project}${projectExists(preview.project) ? '' : ' (baru)'}` : 'Inbox'}
            </span>
            {preview.priority && preview.priority !== 'normal' && (
              <span className="rounded-md bg-white/85 px-1.5 font-semibold text-on-accent">Prioritas {PRIORITY_LABEL[preview.priority].toLowerCase()}</span>
            )}
          </span>
        ) : (
          <span className="font-bold">Hmm… {preview.message}</span>
        )}
      </div>
    </form>
  );
}

// ------------------------------------------------------------------ detail drawer

const EVENT_STYLE: Record<TaskEventDto['type'], { icon: ReactNode; bg: string }> = {
  created: { icon: <Plus className="size-3.5" />, bg: 'bg-sun' },
  edited: { icon: <Pencil className="size-3.5" />, bg: 'bg-grape' },
  status_changed: { icon: <Play className="size-3.5" />, bg: 'bg-sky' },
  done: { icon: <Check className="size-3.5" />, bg: 'bg-mint' },
  snoozed: { icon: <AlarmClock className="size-3.5" />, bg: 'bg-pink' },
  reminded: { icon: <Bell className="size-3.5" />, bg: 'bg-tomato' },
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
  const online = useOnline();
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
      <div className="flex items-start justify-between gap-3 border-b-2 border-ink bg-sun px-6 py-4 text-on-accent">
        <div>
          <p className="text-xs font-extrabold tracking-wider uppercase">Task #{task.id}</p>
          <p className="text-sm font-semibold">
            Dibuat {relativeTime(task.createdAt)} · {formatDateTime(task.createdAt, tz)}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup"
          className="sticker-sm press flex size-9 cursor-pointer items-center justify-center bg-surface text-fg"
        >
          <X className="size-5" />
        </button>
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
          <Field label={`Tenggat (${tz.split('/')[1] ?? tz})`}>{(id) => <Input id={id} type="datetime-local" value={form.due} onChange={set('due')} />}</Field>
        </div>
        <Field label="Catatan">
          {(id) => <textarea id={id} value={form.notes} onChange={set('notes')} rows={4} className={textareaClass} placeholder="Detail, link, dsb." />}
        </Field>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button type="submit" loading={update.isPending} disabled={!online}>
            Simpan
          </Button>
          {isOpen(task) && (
            <Button type="button" variant="secondary" icon={<Check className="size-4 stroke-[3]" />} onClick={() => actions.done(task)} disabled={!online}>
              Selesai
            </Button>
          )}
          <div className="ml-auto">
            {confirmDelete ? (
              <span className="flex items-center gap-2">
                <span className="text-sm font-semibold">Yakin?</span>
                <Button type="button" size="sm" variant="danger" onClick={() => actions.remove(task, onClose)}>
                  Hapus
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                  Batal
                </Button>
              </span>
            ) : (
              <IconButton label="Hapus task" tone="danger" onClick={() => setConfirmDelete(true)} disabled={!online}>
                <Trash2 className="size-4" />
              </IconButton>
            )}
          </div>
        </div>
      </form>

      <section className="border-t-2 border-dashed border-ink/25 px-6 py-5" aria-labelledby="history-h">
        <h3 id="history-h" className="mb-4 flex items-center gap-2 text-base font-extrabold text-fg">
          <History className="size-5" aria-hidden /> Riwayat
        </h3>
        {events.isLoading ? (
          <p className="text-sm text-muted">Memuat…</p>
        ) : (
          <ol className="relative space-y-4 border-l-2 border-ink pl-6">
            {[...(events.data ?? [])].reverse().map((e) => (
              <li key={e.id} className="relative">
                <span
                  className={cx(
                    'absolute top-0 -left-[39px] flex size-7 items-center justify-center rounded-full border-2 border-ink text-on-accent',
                    EVENT_STYLE[e.type].bg,
                  )}
                >
                  {EVENT_STYLE[e.type].icon}
                </span>
                <p className="text-sm font-semibold text-fg">{describeEvent(e, tz)}</p>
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
