import { DateTime } from 'luxon';
import type { Priority, ProjectDto, TaskDto, TaskStatus } from '@tt/shared';
import type { Button } from '../channels/channel.js';

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const STATUS_ICON: Record<TaskStatus, string> = {
  todo: '⚪',
  doing: '🔵',
  waiting: '🟡',
  done: '✅',
  cancelled: '⛔',
};
export const STATUS_LABEL: Record<TaskStatus, string> = {
  todo: 'To do',
  doing: 'Dikerjakan',
  waiting: 'Menunggu',
  done: 'Selesai',
  cancelled: 'Dibatalkan',
};
const PRIORITY_LABEL: Record<Priority, string> = { high: '🔥 Prioritas tinggi', normal: '', low: '🌱 Prioritas rendah' };

/** "Kam, 17 Des · 15:00" (year shown only when it differs from now). */
export function formatDue(iso: string | Date, timezone: string, now = new Date()): string {
  const d = (typeof iso === 'string' ? DateTime.fromISO(iso) : DateTime.fromJSDate(iso)).setZone(timezone).setLocale('id');
  const n = DateTime.fromJSDate(now).setZone(timezone);
  const day = d.hasSame(n, 'day') ? 'Hari ini' : d.hasSame(n.plus({ days: 1 }), 'day') ? 'Besok' : d.toFormat('ccc, d LLL');
  const year = d.year !== n.year ? ` ${d.year}` : '';
  return `${day}${year} · ${d.toFormat('HH:mm')}`;
}

export const isOverdue = (t: TaskDto, now: Date) =>
  !!t.dueAt && new Date(t.dueAt) < now && ['todo', 'doing', 'waiting'].includes(t.status);

export function taskCard(
  t: TaskDto,
  opts: { timezone: string; project?: ProjectDto | null; projectCreated?: boolean; now: Date },
): string {
  const lines = [`<b>#${t.id} ${esc(t.title)}</b>`];
  lines.push(t.dueAt ? `📅 ${formatDue(t.dueAt, opts.timezone, opts.now)}${isOverdue(t, opts.now) ? ' ⚠️ lewat' : ''}` : '📅 Tanpa tenggat');
  lines.push(opts.project ? `📁 ${esc(opts.project.name)}${opts.projectCreated ? ' <i>(project baru)</i>' : ''}` : '📥 Inbox');
  if (PRIORITY_LABEL[t.priority]) lines.push(PRIORITY_LABEL[t.priority]);
  if (t.status !== 'todo') lines.push(`${STATUS_ICON[t.status]} ${STATUS_LABEL[t.status]}`);
  return lines.join('\n');
}

export function taskLine(t: TaskDto, timezone: string, now: Date, projects: Map<number, ProjectDto>): string {
  const parts = [`${STATUS_ICON[t.status]} <b>#${t.id}</b> ${esc(t.title)}`];
  if (t.priority === 'high') parts[0] += ' 🔥';
  const meta: string[] = [];
  if (t.dueAt) meta.push(`${isOverdue(t, now) ? '⚠️ ' : ''}${formatDue(t.dueAt, timezone, now)}`);
  if (t.projectId && projects.get(t.projectId)) meta.push(esc(projects.get(t.projectId)!.name));
  return meta.length ? `${parts[0]}\n    <i>${meta.join(' · ')}</i>` : parts[0]!;
}

/** Quick actions shown under confirmations and reminders. */
export function taskButtons(t: TaskDto): Button[][] {
  if (t.status === 'done' || t.status === 'cancelled') return [];
  const row1: Button[] = [{ text: '✅ Selesai', data: `done:${t.id}` }];
  if (t.status !== 'doing') row1.push({ text: '▶️ Kerjakan', data: `doing:${t.id}` });
  return [row1, [
    { text: '⏰ 1 jam', data: `snz:${t.id}:1h` },
    { text: '🌅 Besok', data: `snz:${t.id}:besok` },
  ]];
}

/** Text equivalent of the buttons, for channels without them (WhatsApp). */
export const taskReplyHint = (t: TaskDto) =>
  t.status === 'done' || t.status === 'cancelled'
    ? ''
    : `\n\n<i>Balas: done ${t.id} · doing ${t.id} · snooze ${t.id} 1h</i>`;

export const HELP_TEXT = [
  '<b>Cara pakai Azrael 🦉</b>',
  '',
  'Kirim pesan biasa untuk membuat task. Contoh:',
  '<code>besok jam 3 sore kirim laporan #kerja !tinggi</code>',
  '',
  '<b>Waktu:</b> hari ini, besok, lusa, senin, jumat depan, minggu depan, 20 des, 20/12, jam 3 sore, 15.30, dalam 2 jam, 30 menit lagi',
  '<b>Project:</b> #nama (dibuat otomatis bila belum ada)',
  '<b>Prioritas:</b> !tinggi, !rendah (atau !1, !3)',
  '',
  '<b>Perintah</b>',
  '/today — hari ini & yang terlewat',
  '/list [project] — semua task terbuka',
  '/overdue — yang lewat tenggat',
  '/inbox — task tanpa project',
  '/projects — daftar project',
  '/done &lt;id&gt; · /doing &lt;id&gt;',
  '/snooze &lt;id&gt; &lt;1h|30m|2d|besok&gt;',
  '/edit &lt;id&gt; &lt;teks baru&gt;',
  '/del &lt;id&gt;',
].join('\n');
