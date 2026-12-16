import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { DateTime } from 'luxon';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { OPEN_STATUSES, type ProjectDto, type TaskDto } from '@tt/shared';
import { Azrael } from '@/components/Azrael';
import { QuickAdd, TaskDrawer, TaskList } from '@/components/tasks';
import { useToast } from '@/components/toast';
import { CountBadge, cx, EmptyState, PriorityBadge, Skeleton } from '@/components/ui';
import { formatDue, formatToday } from '@/lib/format';
import { useMascotMood, type Mood } from '@/lib/mascot';
import { useChannels, useMe, useProjects, useSummary, useTaskMutations, useTasks } from '@/lib/queries';

function greeting(tz: string) {
  const h = DateTime.now().setZone(tz).hour;
  if (h < 11) return 'Selamat pagi';
  if (h < 15) return 'Selamat siang';
  if (h < 18) return 'Selamat sore';
  return 'Selamat malam';
}

// ------------------------------------------------------------------ hero

/** What Azrael says, one line at a time (was the "today at a glance" carousel). */
function SpeechBubble({ lines }: { lines: ReactNode[] }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused || lines.length < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setI((x) => (x + 1) % lines.length), 6500);
    return () => clearInterval(t);
  }, [paused, lines.length]);
  return (
    <div
      className="sticker relative w-full max-w-64 rounded-2xl rounded-br-sm px-4 py-3 text-sm leading-snug text-fg"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      aria-roledescription="carousel"
    >
      <p aria-live={paused ? 'polite' : 'off'} className="min-h-10">
        {lines[i % lines.length]}
      </p>
      {lines.length > 1 && (
        <div className="mt-2 flex gap-1.5">
          {lines.map((_, n) => (
            <button
              key={n}
              type="button"
              aria-label={`Pesan ${n + 1}`}
              aria-current={n === i}
              onClick={() => setI(n)}
              className={cx('h-2.5 cursor-pointer rounded-full border-2 border-ink transition-all', n === i ? 'w-6 bg-ink' : 'w-2.5 bg-surface')}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function Hero({ name, tz, projects }: { name: string; tz: string; projects: ProjectDto[] }) {
  const { data: s } = useSummary();
  const { data: channels } = useChannels();
  const c = s?.counts;
  const next = s?.upcoming[0];
  const linked = (channels ?? []).some((x) => x.channel === 'telegram');
  const base: Mood = !c ? 'idle' : c.overdue > 0 ? 'alert' : c.pending === 0 ? 'sleep' : 'idle';
  const { mood, nonce } = useMascotMood(base, { greet: true });

  const lines: ReactNode[] = [
    next ? (
      <>
        Berikutnya: <b>{next.title}</b>, {formatDue(next.dueAt!, tz).toLowerCase()}.
      </>
    ) : (
      <>Belum ada tenggat. Waktunya nyicil yang di Inbox?</>
    ),
    linked ? (
      <>Aku juga di Telegram. Kirim pesan biasa, nanti aku catat.</>
    ) : (
      <>
        Hubungkan Telegram biar aku bisa ngingetin.{' '}
        <Link to="/settings" className="font-extrabold underline underline-offset-2">
          Caranya
        </Link>
      </>
    ),
    c && c.doneThisWeek > 0 ? (
      <>
        Minggu ini sudah <b>{c.doneThisWeek}</b> yang beres. Keren!
      </>
    ) : (
      <>Centang satu task hari ini, nanti aku joget.</>
    ),
  ];

  return (
    <section className="sticker relative bg-sun text-on-accent" aria-labelledby="hello-h">
      <div className="relative p-5 sm:p-7 md:pr-80">
        <p className="text-sm font-bold opacity-80">{formatToday(tz)}</p>
        <h1 id="hello-h" className="mt-1 text-4xl leading-[1.05] font-extrabold sm:text-5xl">
          {greeting(tz)}, <span className="whitespace-nowrap">{name.split(' ')[0] || 'kamu'}!</span>
        </h1>
        <p className="mt-3 max-w-xl text-base font-medium sm:text-lg">
          {c ? (
            c.pending === 0 ? (
              <>Semua beres. Tidak ada task terbuka.</>
            ) : (
              <>
                Ada <b className="rounded-md bg-white/85 px-1">{c.dueToday} task hari ini</b>
                {c.overdue > 0 && (
                  <>
                    , <b className="rounded-md bg-tomato px-1">{c.overdue} terlewat</b>
                  </>
                )}
                , dan {c.inbox} nganggur di Inbox.
              </>
            )
          ) : (
            <Skeleton className="h-6 w-72 bg-surface/50" />
          )}
        </p>
        <div className="mt-5">
          <QuickAdd tz={tz} projects={projects} variant="hero" />
        </div>
      </div>

      <div className="absolute top-3 right-3 md:hidden">
        <Azrael key={nonce} mood={mood} size={84} />
      </div>
      <div className="pointer-events-none absolute right-5 bottom-0 hidden w-72 flex-col items-end md:flex">
        <div className="pointer-events-auto mb-1">
          <SpeechBubble lines={lines} />
        </div>
        <Azrael key={nonce} mood={mood} size={190} follow label={`Azrael, maskot, sedang ${MOOD_LABEL[mood]}`} className="-mb-3" />
      </div>
    </section>
  );
}

const MOOD_LABEL: Record<Mood, string> = {
  idle: 'santai',
  hello: 'melambai',
  celebrate: 'merayakan',
  sleep: 'tidur',
  curious: 'memperhatikan',
  alert: 'membunyikan lonceng',
  confused: 'bingung',
  shy: 'menutup mata',
};

// ------------------------------------------------------------------ stats

function Stat({ label, value, to, tone, tilt }: { label: string; value: number | undefined; to: string; tone: string; tilt: string }) {
  return (
    <Link to={to} className={cx('sticker press group block p-4 transition-[rotate] hover:rotate-0 sm:p-5', tone, tilt)}>
      <div className="flex items-start justify-between">
        {value === undefined ? (
          <Skeleton className="h-12 w-14" />
        ) : (
          <p className="text-5xl leading-none font-extrabold tabular-nums">{value}</p>
        )}
        <ArrowUpRight className="size-5 opacity-50 transition-opacity group-hover:opacity-100" aria-hidden />
      </div>
      <p className="mt-2 text-sm font-bold">{label}</p>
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
    <section className="sticker overflow-hidden" aria-labelledby="pending-h">
      <div className="flex items-center justify-between gap-3 px-5 pt-5 sm:px-6">
        <h2 id="pending-h" className="text-2xl font-extrabold text-fg">
          Tugas pending <span className="text-muted">{data?.total ?? ''}</span>
        </h2>
        <Link to={seeAll} className="sticker-sm press inline-flex h-9 shrink-0 items-center gap-1.5 bg-surface px-3 text-sm font-bold text-fg">
          Lihat semua <ArrowRight className="size-4" />
        </Link>
      </div>
      <div className="flex gap-2 overflow-x-auto px-5 pt-4 pb-4 sm:px-6" role="tablist" aria-label="Filter project">
        {tabs.map((t) => {
          const active = tab === t.key;
          return (
            <button
              key={String(t.key)}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.key)}
              className={cx(
                'flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-full border-2 border-ink px-3.5 text-sm font-bold transition-colors',
                active ? 'bg-ink text-bg' : 'bg-surface text-fg hover:bg-surface-2',
              )}
            >
              {'color' in t && <span className="size-2.5 rounded-full border-2 border-current" style={{ backgroundColor: t.color }} aria-hidden />}
              {t.label}
              <span className={cx('text-xs tabular-nums', active ? 'opacity-80' : 'text-muted')}>{t.count}</span>
            </button>
          );
        })}
      </div>
      <div className="border-t-2 border-ink">
        {isLoading ? (
          <div className="space-y-3 p-6">
            {[0, 1, 2].map((n) => (
              <Skeleton key={n} className="h-12 w-full" />
            ))}
          </div>
        ) : (
          <TaskList
            tasks={shown}
            projects={pMap}
            tz={tz}
            onOpen={onOpen}
            showProject={tab === 'all'}
            empty={
              <EmptyState mood="celebrate" title="Semua beres!">
                Tidak ada task terbuka di sini. Catat yang baru lewat kotak kuning di atas atau kirim ke bot.
              </EmptyState>
            }
          />
        )}
        {visible.length > shown.length && (
          <div className="border-t-2 border-dashed border-ink/15 px-6 py-3 text-center">
            <Link to={seeAll} className="text-sm font-extrabold text-fg underline underline-offset-4">
              +{visible.length - shown.length} task lainnya
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ right column

function Upcoming({ tz, projects, onOpen }: { tz: string; projects: Map<number, ProjectDto>; onOpen: (t: TaskDto) => void }) {
  const { data, isLoading } = useSummary();
  const items = data?.upcoming ?? [];
  const today = DateTime.now().setZone(tz);
  return (
    <section className="sticker p-5" aria-labelledby="up-h">
      <h2 id="up-h" className="text-2xl font-extrabold text-fg">
        Yang paling dekat
      </h2>
      <p className="text-sm text-muted">Tenggat terdekat, siapkan dari sekarang.</p>
      <div className="mt-4">
        {isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : items.length === 0 ? (
          <EmptyState mood="sleep" title="Belum ada jadwal">
            Task bertenggat akan muncul di sini.
          </EmptyState>
        ) : (
          <ol className="space-y-3">
            {items.map((t) => {
              const p = t.projectId ? projects.get(t.projectId) : undefined;
              const d = DateTime.fromISO(t.dueAt!).setZone(tz).setLocale('id');
              const stub = d.hasSame(today, 'day') ? 'bg-sun' : d.hasSame(today.plus({ days: 1 }), 'day') ? 'bg-sky' : 'bg-surface-2';
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(t)}
                    className="flex w-full cursor-pointer items-stretch gap-3 rounded-xl text-left transition-transform hover:translate-x-0.5"
                  >
                    <span
                      className={cx('flex w-14 shrink-0 flex-col items-center justify-center rounded-xl border-2 border-ink py-1.5 leading-none', stub, stub !== 'bg-surface-2' && 'text-on-accent')}
                    >
                      <span className="text-[11px] font-bold uppercase">{d.toFormat('ccc')}</span>
                      <span className="text-2xl font-extrabold">{d.day}</span>
                      <span className="text-[11px] font-bold">{d.toFormat('LLL')}</span>
                    </span>
                    <span className="min-w-0 flex-1 border-b-2 border-dashed border-ink/15 pb-3">
                      <span className="block truncate font-bold text-fg">{t.title}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-2 text-xs font-semibold text-muted">
                        <span className="text-sm font-extrabold text-fg tabular-nums">{d.toFormat('HH:mm')}</span>
                        {p ? (
                          <span className="inline-flex items-center gap-1">
                            <span className="size-2.5 rounded-full border-2 border-ink" style={{ backgroundColor: p.color }} aria-hidden />
                            {p.name}
                          </span>
                        ) : (
                          'Inbox'
                        )}
                        {t.priority === 'high' && <PriorityBadge priority="high" />}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </div>
      <Link to="/tasks?sort=due" className="sticker-sm press mt-4 flex h-11 items-center justify-center gap-2 bg-surface text-sm font-bold text-fg">
        Lihat semua <ArrowRight className="size-4" />
      </Link>
    </section>
  );
}

function InboxPanel({ projects, onOpen }: { projects: ProjectDto[]; onOpen: (t: TaskDto) => void }) {
  const { data } = useTasks({ status: [...OPEN_STATUSES], project: 'inbox', sort: 'created', limit: 6 });
  const { update } = useTaskMutations();
  const toast = useToast();
  const items = data?.items ?? [];
  return (
    <section className="sticker bg-surface-2 p-5" aria-labelledby="inbox-h">
      <h2 id="inbox-h" className="flex items-center gap-2 text-2xl font-extrabold text-fg">
        Inbox {data && data.total > 0 && <CountBadge>{data.total}</CountBadge>}
      </h2>
      <p className="text-sm text-muted">Belum punya rumah. Kasih project biar rapi.</p>
      {items.length === 0 ? (
        <p className="py-6 text-center text-sm font-bold text-fg">Inbox kosong. Rapi sekali!</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {items.map((t) => (
            <li key={t.id} className="flex items-center gap-2 rounded-xl border-2 border-ink bg-surface py-1.5 pr-1.5 pl-3">
              <button type="button" onClick={() => onOpen(t)} className="min-w-0 flex-1 cursor-pointer truncate text-left text-sm font-bold text-fg hover:underline">
                {t.title}
              </button>
              <label className="sr-only" htmlFor={`cat-${t.id}`}>
                Pindahkan {t.title} ke project
              </label>
              <select
                id={`cat-${t.id}`}
                value=""
                disabled={projects.length === 0}
                onChange={(e) =>
                  update.mutate({ id: t.id, patch: { projectId: Number(e.target.value) } }, { onSuccess: () => toast.success('Dipindah ke project'), onError: toast.error })
                }
                className="h-8 max-w-32 cursor-pointer rounded-lg border-2 border-ink bg-sun px-1.5 text-xs font-bold text-on-accent"
              >
                <option value="">{projects.length ? 'Pindah ke…' : 'Belum ada project'}</option>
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
    </section>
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
    <div className="mx-auto grid max-w-[1400px] gap-7 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0 space-y-7">
        <Hero name={me?.name ?? ''} tz={tz} projects={projects} />

        <section aria-label="Statistik" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat label="Pending" value={c?.pending} to="/tasks" tone="bg-surface text-fg" tilt="-rotate-1" />
          <Stat label="Tenggat hari ini" value={c?.dueToday} to="/tasks?due=today" tone="bg-sky text-on-accent" tilt="rotate-[0.8deg]" />
          <Stat
            label="Terlewat"
            value={c?.overdue}
            to="/tasks?overdue=true"
            tone={c?.overdue ? 'bg-tomato text-on-accent' : 'bg-surface text-fg'}
            tilt="-rotate-[0.6deg]"
          />
          <Stat label="Selesai minggu ini" value={c?.doneThisWeek} to="/tasks?status=done" tone="bg-mint text-on-accent" tilt="rotate-1" />
        </section>

        <PendingTasks tz={tz} projects={projects} onOpen={(t) => setOpen(t.id)} />
      </div>

      <div className="space-y-7">
        <Upcoming tz={tz} projects={pMap} onOpen={(t) => setOpen(t.id)} />
        <InboxPanel projects={projects} onOpen={(t) => setOpen(t.id)} />
      </div>

      <TaskDrawer taskId={open} projects={projects} tz={tz} onClose={() => setOpen(null)} />
    </div>
  );
}
