import { Archive, ArchiveRestore, Check, MoreHorizontal, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import type { ProjectDto } from '@tt/shared';
import sleepUrl from '@mascot/sleep.svg';
import { useToast } from '@/components/toast';
import { Button, Card, cx, EmptyState, IconButton, Input, Menu, MenuItem, Skeleton, Toggle } from '@/components/ui';
import { useProjectMutations, useProjects } from '@/lib/queries';

const COLORS = ['#22c55e', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6', '#ec4899', '#64748b'];

function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Warna">
      {COLORS.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === c}
          aria-label={`Warna ${c}`}
          onClick={() => onChange(c)}
          className={cx('flex size-7 cursor-pointer items-center justify-center rounded-full ring-offset-2 ring-offset-surface transition', value === c && 'ring-2 ring-brand-500')}
          style={{ backgroundColor: c }}
        >
          {value === c && <Check className="size-4 text-white" aria-hidden />}
        </button>
      ))}
    </div>
  );
}

function ProjectCard({ p }: { p: ProjectDto }) {
  const m = useProjectMutations();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(p.name);
  const [color, setColor] = useState(p.color);
  const [confirm, setConfirm] = useState(false);
  const pct = p.taskCount ? Math.round((p.doneCount / p.taskCount) * 100) : 0;
  const archived = !!p.archivedAt;

  const save = (e: FormEvent) => {
    e.preventDefault();
    m.update.mutate(
      { id: p.id, patch: { name, color } },
      { onSuccess: () => (setEditing(false), toast.success('Project diperbarui')), onError: toast.error },
    );
  };

  return (
    <Card as="article" className={cx('flex flex-col p-5', archived && 'opacity-70')}>
      {editing ? (
        <form onSubmit={save} className="space-y-3">
          <label className="sr-only" htmlFor={`name-${p.id}`}>
            Nama project
          </label>
          <Input id={`name-${p.id}`} value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoFocus />
          <ColorPicker value={color} onChange={setColor} />
          <div className="flex gap-2">
            <Button size="sm" type="submit" loading={m.update.isPending}>
              Simpan
            </Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => (setEditing(false), setName(p.name), setColor(p.color))}>
              Batal
            </Button>
          </div>
        </form>
      ) : (
        <>
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl text-base font-bold text-white" style={{ backgroundColor: p.color }} aria-hidden>
                {p.name[0]?.toUpperCase()}
              </span>
              <div className="min-w-0">
                <h3 className="truncate font-semibold text-fg">{p.name}</h3>
                <p className="text-xs text-muted">{archived ? 'Diarsipkan' : `${p.taskCount - p.doneCount} task terbuka`}</p>
              </div>
            </div>
            <Menu
              trigger={(t) => (
                <IconButton label={`Aksi untuk ${p.name}`} {...t}>
                  <MoreHorizontal className="size-5" />
                </IconButton>
              )}
            >
              {(close) => (
                <>
                  <MenuItem icon={<Pencil className="size-4" />} onClick={() => (close(), setEditing(true))}>
                    Ubah nama & warna
                  </MenuItem>
                  <MenuItem
                    icon={archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
                    onClick={() => {
                      close();
                      m.update.mutate(
                        { id: p.id, patch: { archived: !archived } },
                        { onSuccess: () => toast.info(archived ? 'Project dipulihkan' : 'Project diarsipkan'), onError: toast.error },
                      );
                    }}
                  >
                    {archived ? 'Pulihkan' : 'Arsipkan'}
                  </MenuItem>
                  <MenuItem danger icon={<Trash2 className="size-4" />} onClick={() => (close(), setConfirm(true))}>
                    Hapus
                  </MenuItem>
                </>
              )}
            </Menu>
          </div>

          <div className="mt-5">
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-medium text-muted">Progres</span>
              <span className="font-semibold tabular-nums text-fg">
                {p.doneCount}/{p.taskCount} · {pct}%
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Progres ${p.name}`}>
              <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${pct}%`, backgroundColor: p.color }} />
            </div>
          </div>

          {confirm ? (
            <div className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-900/30 dark:text-red-200" role="alert">
              Hapus <b>{p.name}</b>? Task-nya pindah ke Inbox.
              <div className="mt-2 flex gap-2">
                <Button size="sm" variant="danger" loading={m.remove.isPending} onClick={() => m.remove.mutate(p.id, { onSuccess: () => toast.info('Project dihapus'), onError: toast.error })}>
                  Hapus
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
                  Batal
                </Button>
              </div>
            </div>
          ) : (
            <Link to={`/tasks?project=${p.id}`} className="mt-4 text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">
              Lihat task →
            </Link>
          )}
        </>
      )}
    </Card>
  );
}

export function ProjectsPage() {
  const [showArchived, setShowArchived] = useState(false);
  const { data: projects, isLoading } = useProjects(showArchived);
  const m = useProjectMutations();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState(COLORS[1]!);

  const create = (e: FormEvent) => {
    e.preventDefault();
    m.create.mutate(
      { name, color },
      {
        onSuccess: () => {
          setName('');
          setAdding(false);
          toast.success('Project dibuat');
        },
        onError: toast.error,
      },
    );
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-fg">Projects</h1>
          <p className="text-sm text-muted">Kelompokkan task. Dari chat, cukup tulis #nama.</p>
        </div>
        <div className="flex items-center gap-4">
          <div className="w-44">
            <Toggle checked={showArchived} onChange={setShowArchived} label="Tampilkan arsip" />
          </div>
          {!adding && (
            <Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
              Project baru
            </Button>
          )}
        </div>
      </div>

      {adding && (
        <Card className="p-5">
          <form onSubmit={create} className="flex flex-col gap-4 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-1.5">
              <label htmlFor="new-project" className="text-sm font-medium text-fg">
                Nama
              </label>
              <Input id="new-project" value={name} onChange={(e) => setName(e.target.value)} placeholder="mis. Skripsi" required maxLength={80} autoFocus />
            </div>
            <ColorPicker value={color} onChange={setColor} />
            <div className="flex gap-2">
              <Button type="submit" loading={m.create.isPending}>
                Buat
              </Button>
              <IconButton label="Batal" onClick={() => setAdding(false)}>
                <X className="size-5" />
              </IconButton>
            </div>
          </form>
        </Card>
      )}

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((n) => (
            <Skeleton key={n} className="h-40" />
          ))}
        </div>
      ) : projects && projects.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {projects.map((p) => (
            <ProjectCard key={p.id} p={p} />
          ))}
        </div>
      ) : (
        <Card>
          <EmptyState image={sleepUrl} title="Belum ada project">
            Buat di sini, atau tulis <span className="font-mono">#nama</span> di pesan ke bot dan project-nya dibuat otomatis.
          </EmptyState>
        </Card>
      )}
    </div>
  );
}
