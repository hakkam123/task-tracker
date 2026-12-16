import { DateTime } from 'luxon';
import type { Priority, TaskDto, TaskEventDto, TaskSource, TaskStatus } from '@tt/shared';

export const STATUS_LABEL: Record<TaskStatus, string> = {
  todo: 'To do',
  doing: 'Dikerjakan',
  waiting: 'Menunggu',
  done: 'Selesai',
  cancelled: 'Dibatalkan',
};

export const PRIORITY_LABEL: Record<Priority, string> = { high: 'Tinggi', normal: 'Normal', low: 'Rendah' };

export const SOURCE_LABEL: Record<TaskSource, string> = { web: 'web', telegram: 'Telegram', whatsapp: 'WhatsApp' };

export const isOpen = (t: Pick<TaskDto, 'status'>) => t.status === 'todo' || t.status === 'doing' || t.status === 'waiting';

export const isOverdue = (t: Pick<TaskDto, 'status' | 'dueAt'>, now = new Date()) =>
  isOpen(t) && !!t.dueAt && new Date(t.dueAt) < now;

const dt = (iso: string, tz: string) => DateTime.fromISO(iso).setZone(tz).setLocale('id');

/** "Hari ini · 15:00", "Besok · 09:00", "Kam, 18 Des · 15:00" (+ year if different). */
export function formatDue(iso: string, tz: string, now = new Date()): string {
  const d = dt(iso, tz);
  const n = DateTime.fromJSDate(now).setZone(tz);
  const day = d.hasSame(n, 'day')
    ? 'Hari ini'
    : d.hasSame(n.plus({ days: 1 }), 'day')
      ? 'Besok'
      : d.hasSame(n.minus({ days: 1 }), 'day')
        ? 'Kemarin'
        : d.toFormat('ccc, d LLL') + (d.year !== n.year ? ` ${d.year}` : '');
  return `${day} · ${d.toFormat('HH:mm')}`;
}

export const formatDayMonth = (iso: string, tz: string) => dt(iso, tz).toFormat('d LLL');
export const formatTime = (iso: string, tz: string) => dt(iso, tz).toFormat('HH:mm');
export const formatWeekday = (iso: string, tz: string) => dt(iso, tz).toFormat('cccc');
export const formatDateTime = (iso: string, tz: string) => dt(iso, tz).toFormat("d LLL yyyy, HH:mm");

export function formatToday(tz: string, now = new Date()) {
  return DateTime.fromJSDate(now).setZone(tz).setLocale('id').toFormat('cccc, d LLLL yyyy');
}

/** For <input type="datetime-local"> in the user's timezone (not the browser's). */
export const toLocalInput = (iso: string | null, tz: string) => (iso ? dt(iso, tz).toFormat("yyyy-MM-dd'T'HH:mm") : '');
export const fromLocalInput = (value: string, tz: string) =>
  value ? DateTime.fromISO(value, { zone: tz }).toUTC().toISO() : null;

/** "3 jam lalu", "baru saja". */
export function relativeTime(iso: string, now = new Date()): string {
  return DateTime.fromISO(iso).setLocale('id').toRelative({ base: DateTime.fromJSDate(now) }) ?? '';
}

const FIELD_LABEL: Record<string, string> = {
  title: 'judul',
  notes: 'catatan',
  projectId: 'project',
  priority: 'prioritas',
  dueAt: 'tenggat',
};

/** Human description of a history entry. */
export function describeEvent(e: TaskEventDto, tz: string): string {
  const p = e.payload as Record<string, unknown>;
  const via = typeof p.source === 'string' ? ` lewat ${SOURCE_LABEL[p.source as TaskSource] ?? p.source}` : '';
  switch (e.type) {
    case 'created':
      return `Dibuat${via}`;
    case 'done':
      return `Ditandai selesai${via}`;
    case 'status_changed':
      return `Status ${STATUS_LABEL[p.from as TaskStatus] ?? p.from} → ${STATUS_LABEL[p.to as TaskStatus] ?? p.to}${via}`;
    case 'edited': {
      const fields = Object.keys((p.changes as Record<string, unknown>) ?? {}).map((f) => FIELD_LABEL[f] ?? f);
      return `Diubah: ${fields.join(', ')}${via}`;
    }
    case 'snoozed':
      return `Ditunda ke ${typeof p.to === 'string' ? formatDue(p.to, tz) : '—'}${via}`;
    case 'reminded': {
      const kind = p.kind === 'overdue' ? 'Pengingat lewat tenggat' : 'Pengingat';
      const ch = typeof p.channel === 'string' ? ` ke ${SOURCE_LABEL[p.channel as TaskSource] ?? p.channel}` : '';
      return `${kind} dikirim${ch}`;
    }
    default:
      return e.type;
  }
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
