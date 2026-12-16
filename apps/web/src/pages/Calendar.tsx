import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { DateTime } from 'luxon';
import { useMemo, useState, type DragEvent, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import type { ProjectDto, TaskDto } from '@tt/shared';
import { Azrael } from '@/components/Azrael';
import { CheckButton, TaskDrawer, TaskQuickActions } from '@/components/tasks';
import { useToast } from '@/components/toast';
import { Button, cx, IconButton, Input, Skeleton } from '@/components/ui';
import { isOpen, isOverdue } from '@/lib/format';
import { useOnline } from '@/lib/online';
import { useMe, useProjects, useTaskMutations, useTasks } from '@/lib/queries';

const WEEKDAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const MAX_CHIPS = 3;
const DAY_FMT = 'yyyy-MM-dd';

/** Month grid, Monday first, always 6 rows so the layout doesn't jump between months. */
export function monthGrid(month: DateTime) {
  const start = month.startOf('month').startOf('week');
  return Array.from({ length: 42 }, (_, i) => start.plus({ days: i }));
}

export function CalendarPage() {
  const { data: me } = useMe();
  const tz = me?.timezone ?? 'Asia/Jakarta';
  const { data: projects = [] } = useProjects();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const toast = useToast();
  const online = useOnline();
  const { update } = useTaskMutations();

  const today = DateTime.now().setZone(tz).setLocale('id').startOf('day');
  // ?m=2026-12 and ?d=2026-12-16 keep the view linkable and survive reloads.
  const month = (params.get('m') ? DateTime.fromFormat(params.get('m')!, 'yyyy-MM', { zone: tz, locale: 'id' }) : today).startOf('month');
  const selected = params.get('d') ?? today.toFormat(DAY_FMT);
  const days = useMemo(() => monthGrid(month), [month.toISODate()]);

  const go = (m: DateTime, d?: string) => {
    const next = new URLSearchParams(params);
    next.set('m', m.toFormat('yyyy-MM'));
    if (d) next.set('d', d);
    setParams(next, { replace: true });
  };

  const { data, isLoading } = useTasks({
    status: [],
    dueFrom: days[0]!.toUTC().toISO()!,
    dueTo: days[41]!.endOf('day').toUTC().toISO()!,
    sort: 'due',
    limit: 200,
  });
  const pMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const byDay = useMemo(() => {
    const m = new Map<string, TaskDto[]>();
    for (const t of data?.items ?? []) {
      if (!t.dueAt) continue;
      const k = DateTime.fromISO(t.dueAt).setZone(tz).toFormat(DAY_FMT);
      m.set(k, [...(m.get(k) ?? []), t]);
    }
    return m;
  }, [data, tz]);

  const reschedule = (taskId: number, day: string) => {
    const t = data?.items.find((x) => x.id === taskId);
    if (!t?.dueAt) return;
    const from = DateTime.fromISO(t.dueAt).setZone(tz);
    const target = DateTime.fromFormat(day, DAY_FMT, { zone: tz });
    if (from.hasSame(target, 'day')) return;
    // Keep the time of day, only move the date.
    const dueAt = target.set({ hour: from.hour, minute: from.minute }).toUTC().toISO()!;
    update.mutate(
      { id: t.id, patch: { dueAt } },
      {
        onSuccess: () => toast.success(`"${t.title}" dipindah ke ${target.setLocale('id').toFormat('cccc, d LLL')}`),
        onError: toast.error,
      },
    );
  };

  const onDrop = (e: DragEvent, day: string) => {
    e.preventDefault();
    setDragOver(null);
    const id = Number(e.dataTransfer.getData('text/task-id'));
    if (id) reschedule(id, day);
  };

  const selDate = DateTime.fromFormat(selected, DAY_FMT, { zone: tz, locale: 'id' });
  const selTasks = byDay.get(selected) ?? [];
  const monthTotal = (data?.items ?? []).filter((t) => t.dueAt && DateTime.fromISO(t.dueAt).setZone(tz).hasSame(month, 'month')).length;

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl font-extrabold text-fg">
            <span className="marker">Kalender</span>
          </h1>
          <p className="mt-1 text-sm text-muted">
            {monthTotal} task bertenggat bulan ini.<span className="hidden sm:inline"> Seret task ke tanggal lain untuk memindahkannya.</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <IconButton label="Bulan sebelumnya" onClick={() => go(month.minus({ months: 1 }))}>
            <ChevronLeft className="size-5" />
          </IconButton>
          <h2 className="min-w-40 text-center text-xl font-extrabold text-fg capitalize" aria-live="polite">
            {month.setLocale('id').toFormat('LLLL yyyy')}
          </h2>
          <IconButton label="Bulan berikutnya" onClick={() => go(month.plus({ months: 1 }))}>
            <ChevronRight className="size-5" />
          </IconButton>
          <Button size="sm" variant="secondary" onClick={() => go(today, today.toFormat(DAY_FMT))}>
            Hari ini
          </Button>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
        <section className="sticker overflow-hidden" aria-label="Kalender bulanan">
          <div className="grid grid-cols-7 border-b-2 border-ink bg-sun">
            {WEEKDAYS.map((w, i) => (
              <div key={w} className={cx('py-2 text-center text-xs font-extrabold tracking-wider text-on-accent uppercase', i >= 5 && 'opacity-70')}>
                {w}
              </div>
            ))}
          </div>
          {isLoading ? (
            <div className="grid grid-cols-7 gap-px p-3">
              {Array.from({ length: 35 }, (_, i) => (
                <Skeleton key={i} className="h-20" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-7" role="grid">
              {days.map((d, i) => {
                const key = d.toFormat(DAY_FMT);
                const tasks = byDay.get(key) ?? [];
                const inMonth = d.hasSame(month, 'month');
                const isToday = d.hasSame(today, 'day');
                const isSel = key === selected;
                const late = tasks.some((t) => isOverdue(t));
                return (
                  <div
                    key={key}
                    role="gridcell"
                    aria-selected={isSel}
                    onDragOver={(e) => {
                      if (!online) return;
                      e.preventDefault();
                      setDragOver(key);
                    }}
                    onDragLeave={() => setDragOver((k) => (k === key ? null : k))}
                    onDrop={(e) => onDrop(e, key)}
                    className={cx(
                      'group relative min-h-16 border-ink/15 p-1 sm:min-h-28 sm:p-1.5',
                      i % 7 !== 6 && 'border-r-2',
                      i < 35 && 'border-b-2',
                      !inMonth && 'bg-surface-2/60',
                      isSel && 'bg-sun/25',
                      dragOver === key && 'bg-mint/30 outline-2 -outline-offset-2 outline-ink outline-dashed',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => go(month, key)}
                      aria-label={`${d.setLocale('id').toFormat('cccc, d LLLL')}, ${tasks.length} task`}
                      className="absolute inset-0 cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink"
                    />
                    <div className="pointer-events-none relative flex items-center justify-between">
                      <span
                        className={cx(
                          'grid size-7 place-items-center rounded-full text-sm font-extrabold',
                          isToday ? 'border-2 border-ink bg-tomato text-on-accent' : inMonth ? 'text-fg' : 'text-muted/60',
                        )}
                      >
                        {d.day}
                      </span>
                      {late && <span className="size-2.5 rounded-full border-2 border-ink bg-tomato" title="Ada yang terlewat" />}
                    </div>
                    {/* Mobile: dots only. */}
                    <div className="pointer-events-none relative mt-1 flex flex-wrap gap-0.5 sm:hidden">
                      {tasks.slice(0, 4).map((t) => (
                        <span key={t.id} className="size-2 rounded-full border border-ink" style={{ background: chipColor(t, pMap) }} />
                      ))}
                    </div>
                    <ul className="relative mt-1 hidden space-y-1 sm:block">
                      {tasks.slice(0, MAX_CHIPS).map((t) => (
                        <li key={t.id}>
                          <CalendarChip task={t} tz={tz} projects={pMap} draggable={online} onOpen={() => setOpen(t.id)} />
                        </li>
                      ))}
                      {tasks.length > MAX_CHIPS && (
                        <li className="pointer-events-none px-1 text-[11px] font-bold text-muted">+{tasks.length - MAX_CHIPS} lagi</li>
                      )}
                    </ul>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <aside className="sticker h-fit overflow-hidden" aria-labelledby="day-h">
          <div className="flex items-center gap-3 border-b-2 border-ink bg-surface-2 px-5 py-4">
            <div className="grid w-14 shrink-0 place-items-center rounded-xl border-2 border-ink bg-surface py-1 shadow-[3px_3px_0_var(--shadow)]">
              <span className="text-[10px] font-extrabold text-tomato uppercase">{selDate.toFormat('LLL')}</span>
              <span className="text-2xl leading-none font-extrabold text-fg">{selDate.day}</span>
            </div>
            <div className="min-w-0">
              <h2 id="day-h" className="text-lg font-extrabold text-fg">
                {selDate.hasSame(today, 'day') ? 'Hari ini' : selDate.toFormat('cccc')}
              </h2>
              <p className="text-xs text-muted">
                {selTasks.length === 0 ? 'Kosong' : `${selTasks.filter(isOpen).length} terbuka · ${selTasks.length} total`}
              </p>
            </div>
          </div>
          <AddOnDay day={selDate} tz={tz} projects={projects} disabled={!online} />
          {selTasks.length === 0 ? (
            <div className="flex flex-col items-center px-5 pb-6 text-center">
              <Azrael mood="sleep" size={110} />
              <p className="mt-1 text-sm font-bold text-fg">Tidak ada tenggat.</p>
              <p className="text-xs text-muted">Hari santai. Azrael tidur dulu.</p>
            </div>
          ) : (
            <ul className="divide-y-2 divide-dashed divide-ink/15">
              {selTasks.map((t) => (
                <AgendaItem key={t.id} task={t} tz={tz} projects={pMap} onOpen={() => setOpen(t.id)} />
              ))}
            </ul>
          )}
        </aside>
      </div>

      <TaskDrawer taskId={open} projects={projects} tz={tz} onClose={() => setOpen(null)} />
    </div>
  );
}

function chipColor(t: TaskDto, projects: Map<number, ProjectDto>) {
  return (t.projectId && projects.get(t.projectId)?.color) || 'var(--surface-2)';
}

function CalendarChip({
  task: t,
  tz,
  projects,
  draggable,
  onOpen,
}: {
  task: TaskDto;
  tz: string;
  projects: Map<number, ProjectDto>;
  draggable: boolean;
  onOpen: () => void;
}) {
  const done = t.status === 'done' || t.status === 'cancelled';
  const late = isOverdue(t);
  return (
    <button
      type="button"
      draggable={draggable && !done}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/task-id', String(t.id));
        e.dataTransfer.effectAllowed = 'move';
      }}
      onClick={onOpen}
      title={t.title}
      className={cx(
        'flex w-full cursor-pointer items-center gap-1.5 overflow-hidden rounded-md border-2 border-ink px-1.5 py-0.5 text-left text-[11px] leading-tight font-bold transition-transform hover:-translate-y-px',
        late ? 'bg-tomato text-on-accent' : 'bg-surface text-fg',
        done && 'opacity-55',
        draggable && !done && 'active:cursor-grabbing',
      )}
    >
      <span className="size-2 shrink-0 rounded-full border border-ink" style={{ background: chipColor(t, projects) }} aria-hidden />
      <span className="hidden shrink-0 tabular-nums opacity-75 2xl:inline">{DateTime.fromISO(t.dueAt!).setZone(tz).toFormat('HH:mm')}</span>
      <span className={cx('truncate', done && 'line-through')}>{t.title}</span>
    </button>
  );
}

/** "Add on this date": title, time and project; the date comes from the selected day. */
function AddOnDay({ day, tz, projects, disabled }: { day: DateTime; tz: string; projects: ProjectDto[]; disabled: boolean }) {
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('09:00');
  const [projectId, setProjectId] = useState('');
  const { create } = useTaskMutations();
  const toast = useToast();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const [h, m] = time.split(':').map(Number);
    const dueAt = DateTime.fromObject({ year: day.year, month: day.month, day: day.day, hour: h, minute: m }, { zone: tz }).toUTC().toISO()!;
    create.mutate(
      { title: title.trim(), dueAt, projectId: projectId ? Number(projectId) : null },
      {
        onSuccess: (t) => {
          setTitle('');
          toast.success(`#${t.id} dicatat`);
        },
        onError: toast.error,
      },
    );
  };
  return (
    <form onSubmit={submit} className="space-y-2 border-b-2 border-ink/15 px-5 py-4">
      <label htmlFor="cal-title" className="sr-only">
        Judul task baru
      </label>
      <div className="flex gap-2">
        <Input id="cal-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Task baru di hari ini…" disabled={disabled} />
        <Button type="submit" icon={<Plus className="size-4" />} loading={create.isPending} disabled={disabled || !title.trim()} aria-label="Tambah" className="w-11 shrink-0 px-0" />
      </div>
      <div className="flex gap-2">
        <label className="sr-only" htmlFor="cal-time">
          Jam
        </label>
        <input
          id="cal-time"
          type="time"
          value={time}
          onChange={(e) => setTime(e.target.value)}
          disabled={disabled}
          className="h-9 rounded-lg border-2 border-ink bg-surface px-2 text-sm font-semibold text-fg"
        />
        <label className="sr-only" htmlFor="cal-project">
          Project
        </label>
        <select
          id="cal-project"
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          disabled={disabled}
          className="h-9 min-w-0 flex-1 rounded-lg border-2 border-ink bg-surface px-2 text-sm font-semibold text-fg"
        >
          <option value="">Inbox</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
    </form>
  );
}

function AgendaItem({ task: t, tz, projects, onOpen }: { task: TaskDto; tz: string; projects: Map<number, ProjectDto>; onOpen: () => void }) {
  const p = t.projectId ? projects.get(t.projectId) : undefined;
  const late = isOverdue(t);
  const done = !isOpen(t);
  return (
    <li className="group flex items-center gap-3 px-4 py-3">
      <CheckButton task={t} tz={tz} />
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 cursor-pointer text-left">
        <span className={cx('block truncate text-sm font-bold text-fg', done && 'text-muted line-through')}>{t.title}</span>
        <span className="mt-0.5 flex items-center gap-2 text-xs text-muted">
          <span className={cx('font-extrabold tabular-nums', late ? 'rounded-md bg-tomato px-1 text-on-accent' : 'text-fg')}>
            {DateTime.fromISO(t.dueAt!).setZone(tz).toFormat('HH:mm')}
          </span>
          <span className="flex min-w-0 items-center gap-1 truncate">
            <span className="size-2 shrink-0 rounded-full border border-ink" style={{ background: p?.color ?? 'var(--surface-2)' }} aria-hidden />
            {p?.name ?? 'Inbox'}
          </span>
        </span>
      </button>
      <div className="opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
        <TaskQuickActions task={t} tz={tz} />
      </div>
    </li>
  );
}
