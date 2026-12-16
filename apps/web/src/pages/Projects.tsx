import { Archive, ArchiveRestore, Check, MoreHorizontal, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import type { ProjectDto } from '@tt/shared';
import { useToast } from '@/components/toast';
import { Button, Card, cx, EmptyState, IconButton, Input, Menu, MenuItem, Skeleton, Toggle } from '@/components/ui';
import { useProjectMutations, useProjects } from '@/lib/queries';

const COLORS = ['#3ECF8E', '#5CB8FF', '#FFC93C', '#FF6B57', '#B69CFF', '#FF9EC7', '#FF8A3D', '#2EC4B6'];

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
          className={cx('flex size-8 cursor-pointer items-center justify-center rounded-full border-2 border-ink transition-transform hover:scale-110', value === c && 'scale-110 shadow-[2px_2px_0_var(--shadow)]')}
          style={{ backgroundColor: c }}
        >
          {value === c && <Check className="size-4 stroke-[3] text-on-accent" aria-hidden />}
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
    <article className={cx('sticker relative mt-4 flex flex-col p-5 pt-6', archived && 'opacity-70')}>
      {/* Folder tab in the project's colour. */}
      <span className="absolute -top-4 left-5 h-6 w-20 rounded-t-xl border-2 border-b-0 border-ink" style={{ backgroundColor: p.color }} aria-hidden />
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
              <div className="min-w-0">
                <h3 className="truncate text-xl font-extrabold text-fg">{p.name}</h3>
                <p className="text-sm font-semibold text-muted">{archived ? 'Diarsipkan' : `${p.taskCount - p.doneCount} task terbuka`}</p>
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
            <div className="mb-1.5 flex items-end justify-between">
              <span className="text-3xl leading-none font-extrabold tabular-nums text-fg">{pct}%</span>
              <span className="text-xs font-bold tabular-nums text-muted">
                {p.doneCount}/{p.taskCount} selesai
              </span>
            </div>
            <div className="h-4 overflow-hidden rounded-full border-2 border-ink bg-surface-2" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Progres ${p.name}`}>
              <div className="h-full border-r-2 border-ink transition-[width] duration-500" style={{ width: `${pct}%`, backgroundColor: p.color }} />
            </div>
          </div>

          {confirm ? (
            <div className="mt-4 rounded-xl border-2 border-ink bg-tomato p-3 text-sm font-semibold text-on-accent" role="alert">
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
            <Link to={`/tasks?project=${p.id}`} className="mt-4 inline-flex text-sm font-extrabold text-fg underline-offset-4 hover:underline">
              Lihat task →
            </Link>
          )}
        </>
      )}
    </article>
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
          <h1 className="text-4xl font-extrabold text-fg">
            <span className="marker">Project</span>
          </h1>
          <p className="mt-1 text-sm text-muted">Kelompokkan task. Dari chat cukup tulis #nama, project-nya dibuat otomatis.</p>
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
              <label htmlFor="new-project" className="text-sm font-bold text-fg">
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
        <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
          {projects.map((p) => (
            <ProjectCard key={p.id} p={p} />
          ))}
        </div>
      ) : (
        <Card>
          <EmptyState mood="sleep" title="Belum ada project">
            Buat di sini, atau tulis <span className="font-mono">#nama</span> di pesan ke bot dan project-nya dibuat otomatis.
          </EmptyState>
        </Card>
      )}
    </div>
  );
}
