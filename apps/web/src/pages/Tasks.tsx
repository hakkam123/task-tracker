import { ChevronLeft, ChevronRight, Search, SlidersHorizontal, X } from 'lucide-react';
import { DateTime } from 'luxon';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { OPEN_STATUSES, PRIORITIES, TASK_STATUSES, type TaskStatus } from '@tt/shared';
import { QuickAdd, TaskDrawer, TaskList } from '@/components/tasks';
import { Button, cx, EmptyState, Input, Select, Skeleton } from '@/components/ui';
import { PRIORITY_LABEL, STATUS_LABEL } from '@/lib/format';
import { useMe, useProjects, useTasks, type TaskFilters } from '@/lib/queries';

const PAGE = 25;
const STATUS_ON: Record<TaskStatus, string> = {
  todo: 'bg-ink text-bg',
  doing: 'bg-sky text-on-accent',
  waiting: 'bg-grape text-on-accent',
  done: 'bg-mint text-on-accent',
  cancelled: 'bg-surface-2 text-fg line-through',
};

export function TasksPage() {
  const { data: me } = useMe();
  const tz = me?.timezone ?? 'Asia/Jakarta';
  const { data: projects = [] } = useProjects();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState<number | null>(null);
  const [q, setQ] = useState(params.get('q') ?? '');

  // URL is the source of truth so filters survive reloads and can be linked from the dashboard.
  const statusParam = params.get('status');
  const status = statusParam === 'all' ? [] : statusParam ? statusParam.split(',') : [...OPEN_STATUSES];
  const priority = params.get('priority') ?? '';
  const project = params.get('project') ?? '';
  const overdue = params.get('overdue') === 'true';
  const due = params.get('due') ?? ''; // today | week
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const sort = (params.get('sort') as TaskFilters['sort']) ?? 'due';
  const page = Number(params.get('page') ?? 0);

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    if (!('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };

  // Debounced search.
  useEffect(() => {
    const t = setTimeout(() => {
      if (q !== (params.get('q') ?? '')) set({ q });
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const range = useMemo(() => {
    const now = DateTime.now().setZone(tz);
    if (due === 'today') return { dueFrom: now.startOf('day').toUTC().toISO()!, dueTo: now.endOf('day').toUTC().toISO()! };
    if (due === 'week') return { dueFrom: now.startOf('day').toUTC().toISO()!, dueTo: now.plus({ days: 7 }).endOf('day').toUTC().toISO()! };
    return {
      dueFrom: from ? DateTime.fromISO(from, { zone: tz }).startOf('day').toUTC().toISO()! : undefined,
      dueTo: to ? DateTime.fromISO(to, { zone: tz }).endOf('day').toUTC().toISO()! : undefined,
    };
  }, [due, from, to, tz]);

  const filters: TaskFilters = {
    status,
    priority: priority ? [priority] : undefined,
    project: project || undefined,
    overdue: overdue || undefined,
    q: params.get('q') || undefined,
    sort,
    limit: PAGE,
    offset: page * PAGE,
    ...range,
  };
  const { data, isLoading, isFetching } = useTasks(filters);
  const pMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));

  const toggleStatus = (s: TaskStatus) => {
    const nextList = status.includes(s) ? status.filter((x) => x !== s) : [...status, s];
    set({ status: nextList.length === 0 ? 'all' : nextList.join(',') });
  };
  const activeFilters = [priority, project, overdue ? 'o' : '', due, from, to, params.get('q') ?? ''].filter(Boolean).length;

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl font-extrabold text-fg">
            Semua <span className="marker">tugas</span>
          </h1>
          <p className="mt-1 text-sm text-muted">Dari web, Telegram, dan WhatsApp, semuanya di sini.</p>
        </div>
      </div>

      <QuickAdd tz={tz} projects={projects} />

      <section className="sticker overflow-hidden">
        <div className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <label htmlFor="search" className="sr-only">
                Cari task
              </label>
              <Input id="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari judul atau catatan…" className="pl-10" />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:flex">
              <Select aria-label="Project" value={project} onChange={(e) => set({ project: e.target.value })} className="lg:w-44">
                <option value="">Semua project</option>
                <option value="inbox">Inbox</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
              <Select aria-label="Prioritas" value={priority} onChange={(e) => set({ priority: e.target.value })} className="lg:w-44">
                <option value="">Semua prioritas</option>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_LABEL[p]}
                  </option>
                ))}
              </Select>
              <Select aria-label="Tenggat" value={overdue ? 'overdue' : due} onChange={(e) => {
                const v = e.target.value;
                set({ overdue: v === 'overdue' ? 'true' : null, due: v === 'today' || v === 'week' ? v : null, from: null, to: null });
              }} className="lg:w-44">
                <option value="">Semua tenggat</option>
                <option value="overdue">Terlewat</option>
                <option value="today">Hari ini</option>
                <option value="week">7 hari ke depan</option>
              </Select>
              <Select aria-label="Urutkan" value={sort} onChange={(e) => set({ sort: e.target.value })} className="lg:w-44">
                <option value="due">Urut: tenggat</option>
                <option value="priority">Urut: prioritas</option>
                <option value="created">Urut: terbaru</option>
                <option value="updated">Urut: diubah</option>
              </Select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-extrabold tracking-wider text-fg uppercase">
              <SlidersHorizontal className="size-3.5" aria-hidden /> Status
            </span>
            {TASK_STATUSES.map((s) => {
              const on = status.includes(s);
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleStatus(s)}
                  className={cx(
                    'h-8 cursor-pointer rounded-full border-2 border-ink px-3 text-xs font-bold transition-colors',
                    on ? STATUS_ON[s] : 'bg-surface text-fg hover:bg-surface-2',
                  )}
                >
                  {STATUS_LABEL[s]}
                </button>
              );
            })}
            <span className="mx-1 hidden h-6 w-0.5 rounded bg-ink/20 sm:block" />
            <label className="flex items-center gap-2 text-xs text-muted">
              Dari
              <input type="date" value={from} onChange={(e) => set({ from: e.target.value, due: null, overdue: null })} className="h-8 rounded-lg border-2 border-ink bg-surface px-2 text-xs font-semibold text-fg" />
            </label>
            <label className="flex items-center gap-2 text-xs text-muted">
              s/d
              <input type="date" value={to} onChange={(e) => set({ to: e.target.value, due: null, overdue: null })} className="h-8 rounded-lg border-2 border-ink bg-surface px-2 text-xs font-semibold text-fg" />
            </label>
            {activeFilters > 0 && (
              <Button
                size="sm"
                variant="ghost"
                icon={<X className="size-4" />}
                onClick={() => {
                  setQ('');
                  setParams(new URLSearchParams(), { replace: true });
                }}
              >
                Reset filter
              </Button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between border-t-2 border-ink bg-surface-2 px-5 py-2 text-xs font-bold text-fg">
          <span aria-live="polite">
            {total} task{isFetching && !isLoading ? ' · memperbarui…' : ''}
          </span>
        </div>

        {isLoading ? (
          <div className="space-y-3 p-6">
            {[0, 1, 2, 3].map((n) => (
              <Skeleton key={n} className="h-10 w-full" />
            ))}
          </div>
        ) : (
          <TaskList
            tasks={data?.items ?? []}
            projects={pMap}
            tz={tz}
            onOpen={(t) => setOpen(t.id)}
            empty={
              <EmptyState mood="confused" title="Tidak ada yang cocok">
                Coba ubah filter atau kata kuncinya.
              </EmptyState>
            }
          />
        )}

        {pages > 1 && (
          <nav className="flex items-center justify-between border-t-2 border-ink px-5 py-3" aria-label="Halaman">
            <Button size="sm" variant="secondary" icon={<ChevronLeft className="size-4" />} disabled={page === 0} onClick={() => set({ page: String(page - 1) })}>
              Sebelumnya
            </Button>
            <span className="text-sm font-bold text-fg">
              Halaman {page + 1} dari {pages}
            </span>
            <Button size="sm" variant="secondary" disabled={page + 1 >= pages} onClick={() => set({ page: String(page + 1) })}>
              Berikutnya <ChevronRight className="size-4" />
            </Button>
          </nav>
        )}
      </section>

      <TaskDrawer taskId={open} projects={projects} tz={tz} onClose={() => setOpen(null)} />
    </div>
  );
}
