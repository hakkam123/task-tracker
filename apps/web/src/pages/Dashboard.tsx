import { AlarmClockOff, ArrowRight, BarChart3, CalendarClock, CheckCheck, ClipboardList, Inbox, Send, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { OPEN_STATUSES, type ProjectDto, type TaskDto } from '@tt/shared';
import doneUrl from '@mascot/done.svg';
import helloUrl from '@mascot/hello.svg';
import sleepUrl from '@mascot/sleep.svg';
import { TaskDrawer, QuickAdd, TaskTable } from '@/components/tasks';
import { useToast } from '@/components/toast';
import { Card, CardHeader, CountBadge, cx, EmptyState, PriorityBadge, Skeleton } from '@/components/ui';
import { formatDayMonth, formatDue, formatTime, formatToday, formatWeekday } from '@/lib/format';
import { useChannels, useMe, useProjects, useSummary, useTaskMutations, useTasks } from '@/lib/queries';

// ------------------------------------------------------------------ welcome

function GlanceCarousel({ slides }: { slides: { icon: ReactNode; title: string; body: ReactNode }[] }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused || slides.length < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setI((x) => (x + 1) % slides.length), 7000);
    return () => clearInterval(t);
  }, [paused, slides.length]);
  const s = slides[i % slides.length]!;
  return (
    <div onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <div
        className="flex min-h-28 items-start gap-4 rounded-2xl border border-glance-line bg-glance p-4 sm:p-5"
        aria-roledescription="carousel"
        aria-live={paused ? 'polite' : 'off'}
      >
        <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-glance-line bg-surface text-amber-600 dark:text-amber-400">
          {s.icon}
        </div>
        <div className="min-w-0">
          <p className="font-semibold text-fg">{s.title}</p>
          <div className="mt-1 text-sm text-muted">{s.body}</div>
        </div>
      </div>
      {slides.length > 1 && (
        <div className="mt-3 flex justify-center gap-1.5">
          {slides.map((sl, n) => (
            <button
              key={sl.title}
              type="button"
              aria-label={`Slide ${n + 1}: ${sl.title}`}
              aria-current={n === i}
              onClick={() => setI(n)}
              className={cx('h-2 cursor-pointer rounded-full transition-all duration-200', n === i ? 'w-6 bg-brand-600' : 'w-2 bg-line hover:bg-muted')}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function WelcomeCard({ name, tz }: { name: string; tz: string }) {
  const { data: s } = useSummary();
  const { data: channels } = useChannels();
  const c = s?.counts;
  const next = s?.upcoming[0];
  const linked = (channels ?? []).some((x) => x.channel === 'telegram');

  const slides = [
    {
      icon: <BarChart3 className="size-5" />,
      title: 'Hari ini sekilas',
      body: c ? (
        <>
          <span className="font-semibold text-fg">{c.dueToday}</span> task hari ini,{' '}
          <span className={cx('font-semibold', c.overdue ? 'text-red-600 dark:text-red-400' : 'text-fg')}>{c.overdue}</span> terlewat,{' '}
          <span className="font-semibold text-fg">{c.inbox}</span> di Inbox.
        </>
      ) : (
        'Memuat…'
      ),
    },
    {
      icon: <CalendarClock className="size-5" />,
      title: 'Berikutnya',
      body: next ? (
        <>
          <span className="font-semibold text-fg">{next.title}</span> · {formatDue(next.dueAt!, tz)}
        </>
      ) : (
        'Belum ada tenggat yang akan datang.'
      ),
    },
    {
      icon: <Send className="size-5" />,
      title: linked ? 'Azrael siap di Telegram' : 'Hubungkan Telegram',
      body: linked ? (
        'Kirim pesan biasa ke bot untuk mencatat task; pengingat akan dikirim ke sana.'
      ) : (
        <>
          Supaya bisa mencatat task dari chat dan menerima pengingat.{' '}
          <Link to="/settings" className="font-semibold text-brand-700 underline-offset-2 hover:underline dark:text-brand-300">
            Hubungkan sekarang
          </Link>
        </>
      ),
    },
  ];

  return (
    <Card className="relative overflow-hidden">
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-brand-50 via-surface to-surface dark:from-brand-900/40" aria-hidden />
      <img src={helloUrl} alt="Azrael si burung hantu melambai" className="absolute -top-2 right-2 hidden size-40 sm:block lg:size-44" />
      <div className="relative p-5 sm:p-6">
        <p className="text-sm font-medium text-muted">{formatToday(tz)}</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-fg sm:text-3xl">Hai, {name.split(' ')[0]}</h1>
        <p className="mt-1 text-sm text-muted">Selamat datang kembali. Ini rangkuman task-mu.</p>
        <div className="mt-5 sm:mr-40 lg:mr-44">
          <GlanceCarousel slides={slides} />
        </div>
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ stats

function StatCard({ label, value, icon, tone, to }: { label: string; value: number | undefined; icon: ReactNode; tone: string; to: string }) {
  return (
    <Link
      to={to}
      className={cx(
        'group block rounded-2xl border border-line border-l-4 bg-surface p-5 transition-colors duration-150 hover:bg-surface-2/60',
        tone,
      )}
    >
      <div className="flex items-center justify-between">
        <span className="opacity-90">{icon}</span>
        <ArrowRight className="size-4 text-muted opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
      </div>
      {value === undefined ? <Skeleton className="mt-4 h-9 w-16" /> : <p className="mt-3 text-3xl font-bold tabular-nums text-fg">{value}</p>}
      <p className="mt-1 text-sm font-medium text-muted">{label}</p>
    </Link>
  );
}

// ------------------------------------------------------------------ pending tasks

function PendingTasks({ tz, projects, onOpen }: { tz: string; projects: ProjectDto[]; onOpen: (t: TaskDto) => void }) {
  const { data, isLoading } = useTasks({ status: [...OPEN_STATUSES], sort: 'due', limit: 200 });
  const [tab, setTab] = useState<'all' | 'inbox' | number>('all');
  const tasks = data?.items ?? [];
  const pMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const tabs = [
    { key: 'all' as const, label: 'Semua', count: tasks.length },
    { key: 'inbox' as const, label: 'Inbox', count: tasks.filter((t) => t.projectId === null).length },
    ...projects
      .map((p) => ({ key: p.id, label: p.name, color: p.color, count: tasks.filter((t) => t.projectId === p.id).length }))
      .filter((t) => t.count > 0),
  ];
  const visible = tasks.filter((t) => (tab === 'all' ? true : tab === 'inbox' ? t.projectId === null : t.projectId === tab));
  const shown = visible.slice(0, 10);
  const seeAll = tab === 'all' ? '/tasks' : `/tasks?project=${tab}`;

  return (
    <Card>
      <CardHeader
        title="Pending tasks"
        subtitle={`${data?.total ?? 0} task menunggu di semua project`}
        action={
          <Link to={seeAll} className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">
            Lihat semua <ArrowRight className="size-4" />
          </Link>
        }
      />
      <div className="mt-4 flex gap-1 overflow-x-auto px-4 sm:px-5" role="tablist" aria-label="Filter project">
        {tabs.map((t) => (
          <button
            key={String(t.key)}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cx(
              'flex shrink-0 cursor-pointer items-center gap-2 border-b-2 px-3 pb-3 text-sm font-semibold transition-colors',
              tab === t.key ? 'border-brand-600 text-brand-700 dark:border-brand-400 dark:text-brand-300' : 'border-transparent text-muted hover:text-fg',
            )}
          >
            {'color' in t && <span className="size-2 rounded-full" style={{ backgroundColor: t.color }} aria-hidden />}
            {t.label}
            <CountBadge tone={tab === t.key ? 'brand' : 'muted'}>{t.count}</CountBadge>
          </button>
        ))}
      </div>
      {isLoading ? (
        <div className="space-y-3 border-t border-line p-6">
          {[0, 1, 2].map((n) => (
            <Skeleton key={n} className="h-10 w-full" />
          ))}
        </div>
      ) : (
        <TaskTable
          tasks={shown}
          projects={pMap}
          tz={tz}
          onOpen={onOpen}
          showProject={tab === 'all'}
          empty={
            <div className="border-t border-line">
              <EmptyState image={doneUrl} title="Semua beres!">
                Tidak ada task terbuka di sini. Tambahkan lewat kotak di atas atau kirim ke bot Telegram.
              </EmptyState>
            </div>
          }
        />
      )}
      {visible.length > shown.length && (
        <div className="border-t border-line px-6 py-3 text-center">
          <Link to={seeAll} className="text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">
            +{visible.length - shown.length} task lainnya
          </Link>
        </div>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ right column

function Upcoming({ tz, projects, onOpen }: { tz: string; projects: Map<number, ProjectDto>; onOpen: (t: TaskDto) => void }) {
  const { data, isLoading } = useSummary();
  const items = data?.upcoming ?? [];
  return (
    <Card>
      <CardHeader
        title="Upcoming"
        subtitle="Tenggat terdekat yang perlu disiapkan"
        action={<CalendarClock className="size-5 text-brand-600 dark:text-brand-300" aria-hidden />}
      />
      <div className="px-5 pt-3 pb-5 sm:px-6">
        {isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : items.length === 0 ? (
          <EmptyState image={sleepUrl} title="Belum ada jadwal">
            Task dengan tenggat akan muncul di sini.
          </EmptyState>
        ) : (
          <ol className="divide-y divide-line">
            {items.map((t) => {
              const p = t.projectId ? projects.get(t.projectId) : undefined;
              return (
                <li key={t.id}>
                  <button type="button" onClick={() => onOpen(t)} className="flex w-full cursor-pointer gap-4 py-3.5 text-left">
                    <div className="w-16 shrink-0 border-r border-line pr-3">
                      <p className="text-xs text-muted">{formatDayMonth(t.dueAt!, tz)}</p>
                      <p className="text-sm font-bold tabular-nums text-fg">{formatTime(t.dueAt!, tz)}</p>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-fg">{t.title}</p>
                      <p className="mt-0.5 flex items-center gap-2 text-xs text-muted">
                        {p ? (
                          <>
                            <span className="size-2 rounded-full" style={{ backgroundColor: p.color }} aria-hidden />
                            {p.name}
                          </>
                        ) : (
                          'Inbox'
                        )}
                        {t.priority !== 'normal' && <PriorityBadge priority={t.priority} />}
                      </p>
                      <p className="mt-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">{formatWeekday(t.dueAt!, tz)}</p>
                    </div>
                    <span
                      className={cx('mt-1.5 size-2.5 shrink-0 rounded-full', t.status === 'doing' ? 'bg-sky-500' : 'bg-emerald-500')}
                      aria-label={t.status === 'doing' ? 'Sedang dikerjakan' : 'Terjadwal'}
                    />
                  </button>
                </li>
              );
            })}
          </ol>
        )}
        <Link
          to="/tasks?sort=due"
          className="mt-3 flex h-11 items-center justify-center gap-2 rounded-xl border border-brand-600 text-sm font-semibold text-brand-700 transition-colors hover:bg-brand-50 dark:border-brand-400 dark:text-brand-300 dark:hover:bg-brand-900/30"
        >
          Lihat semua <ArrowRight className="size-4" />
        </Link>
      </div>
    </Card>
  );
}

function InboxPanel({ projects, onOpen }: { projects: ProjectDto[]; onOpen: (t: TaskDto) => void }) {
  const { data } = useTasks({ status: [...OPEN_STATUSES], project: 'inbox', sort: 'created', limit: 6 });
  const { update } = useTaskMutations();
  const toast = useToast();
  const items = data?.items ?? [];
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            Inbox {data && data.total > 0 && <CountBadge tone="muted">{data.total}</CountBadge>}
          </span>
        }
        subtitle="Belum punya project. Kategorikan biar rapi."
        action={<Inbox className="size-5 text-brand-600 dark:text-brand-300" aria-hidden />}
      />
      <div className="px-5 pt-2 pb-5 sm:px-6">
        {items.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">Inbox kosong. Rapi sekali ✓</p>
        ) : (
          <ul className="divide-y divide-line">
            {items.map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-3">
                <button type="button" onClick={() => onOpen(t)} className="min-w-0 flex-1 cursor-pointer truncate text-left text-sm font-medium text-fg hover:underline">
                  {t.title}
                </button>
                <label className="sr-only" htmlFor={`cat-${t.id}`}>
                  Kategorikan {t.title}
                </label>
                <select
                  id={`cat-${t.id}`}
                  value=""
                  disabled={projects.length === 0}
                  onChange={(e) =>
                    update.mutate(
                      { id: t.id, patch: { projectId: Number(e.target.value) } },
                      { onSuccess: () => toast.success('Dipindah ke project'), onError: toast.error },
                    )
                  }
                  className="h-9 max-w-36 cursor-pointer rounded-lg border border-line bg-surface px-2 text-xs font-medium text-fg"
                >
                  <option value="">{projects.length ? 'Kategorikan…' : 'Belum ada project'}</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ page

export function DashboardPage() {
  const { data: me } = useMe();
  const { data: summary } = useSummary();
  const { data: projects = [] } = useProjects();
  const [open, setOpen] = useState<number | null>(null);
  const tz = me?.timezone ?? 'Asia/Jakarta';
  const pMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const c = summary?.counts;

  return (
    <div className="mx-auto grid max-w-[1400px] gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-6">
        <WelcomeCard name={me?.name ?? ''} tz={tz} />

        <section aria-labelledby="stats-h">
          <div className="mb-3 flex items-end justify-between">
            <h2 id="stats-h" className="text-lg font-semibold text-fg">
              Statistik kamu
            </h2>
            <span className="text-xs text-muted">Diperbarui otomatis</span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatCard
              label="Pending"
              value={c?.pending}
              to="/tasks"
              tone="border-l-brand-600"
              icon={<ClipboardList className="size-5 text-brand-600 dark:text-brand-300" />}
            />
            <StatCard
              label="Tenggat hari ini"
              value={c?.dueToday}
              to="/tasks?due=today"
              tone="border-l-sky-500"
              icon={<CalendarClock className="size-5 text-sky-600 dark:text-sky-400" />}
            />
            <StatCard
              label="Terlewat"
              value={c?.overdue}
              to="/tasks?overdue=true"
              tone="border-l-red-500"
              icon={c?.overdue ? <TriangleAlert className="size-5 text-red-600 dark:text-red-400" /> : <AlarmClockOff className="size-5 text-red-500" />}
            />
            <StatCard
              label="Selesai minggu ini"
              value={c?.doneThisWeek}
              to="/tasks?status=done"
              tone="border-l-emerald-500"
              icon={<CheckCheck className="size-5 text-emerald-600 dark:text-emerald-400" />}
            />
          </div>
        </section>

        <QuickAdd tz={tz} projects={projects} />
        <PendingTasks tz={tz} projects={projects} onOpen={(t) => setOpen(t.id)} />
      </div>

      <div className="space-y-6">
        <Upcoming tz={tz} projects={pMap} onOpen={(t) => setOpen(t.id)} />
        <InboxPanel projects={projects} onOpen={(t) => setOpen(t.id)} />
      </div>

      <TaskDrawer taskId={open} projects={projects} tz={tz} onClose={() => setOpen(null)} />
    </div>
  );
}
