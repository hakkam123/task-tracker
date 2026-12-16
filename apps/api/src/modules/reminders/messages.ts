import type { ProjectDto, TaskDto } from '@tt/shared';
import type { ReminderRow } from '../../db/schema.js';
import { untilLabel } from '../../lib/time.js';
import type { OutgoingMessage } from '../channels/channel.js';
import { esc, formatDue, taskButtons, taskCard, taskLine, taskReplyHint } from '../chat/format.js';
import { OVERDUE_NUDGE_HOURS } from './planner.js';

interface Ctx {
  timezone: string;
  now: Date;
  buttons: boolean;
}

const withActions = (task: TaskDto, text: string, buttons: boolean): OutgoingMessage => {
  if (!buttons) return { text: text + taskReplyHint(task) };
  const b = taskButtons(task);
  return b.length ? { text, buttons: b } : { text };
};

export function reminderMessage(
  task: TaskDto,
  reminder: Pick<ReminderRow, 'kind' | 'remindAt'>,
  project: ProjectDto | null,
  ctx: Ctx,
): OutgoingMessage {
  const due = task.dueAt ? new Date(task.dueAt) : null;
  let heading: string;
  if (reminder.kind === 'overdue' && due) {
    const days = Math.max(1, Math.round((ctx.now.getTime() - due.getTime()) / 86_400_000));
    const n = Math.max(1, Math.round((reminder.remindAt.getTime() - due.getTime()) / 86_400_000));
    heading = `⚠️ <b>Masih belum selesai</b> — lewat ${days} hari <i>(pengingat ${Math.min(n, OVERDUE_NUDGE_HOURS.length)}/${OVERDUE_NUDGE_HOURS.length})</i>`;
  } else if (due && due.getTime() <= ctx.now.getTime() + 60_000) {
    heading = '⏰ <b>Waktunya sekarang!</b>';
  } else if (due) {
    const until = untilLabel(due, ctx.now);
    heading = `🔔 <b>Pengingat</b> — tenggat ${until ?? formatDue(due, ctx.timezone, ctx.now)}`;
  } else {
    heading = '🔔 <b>Pengingat</b>';
  }
  return withActions(task, `${heading}\n\n${taskCard(task, { timezone: ctx.timezone, project, now: ctx.now })}`, ctx.buttons);
}

export interface DigestData {
  name: string;
  dueToday: TaskDto[];
  overdue: TaskDto[];
  inboxCount: number;
  projects: Map<number, ProjectDto>;
}

const greeting = (hour: number) => (hour < 11 ? 'Selamat pagi' : hour < 15 ? 'Selamat siang' : hour < 18 ? 'Selamat sore' : 'Selamat malam');

export function digestMessage(d: DigestData, ctx: Omit<Ctx, 'buttons'>): OutgoingMessage {
  const local = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', timeZone: ctx.timezone }).format(ctx.now);
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: ctx.timezone }).format(ctx.now));
  const lines = [`☀️ <b>${greeting(hour)}, ${esc(d.name)}!</b>`, `<i>${local}</i>`];
  const line = (t: TaskDto) => taskLine(t, ctx.timezone, ctx.now, d.projects);

  if (d.dueToday.length === 0 && d.overdue.length === 0) {
    lines.push('', 'Tidak ada tenggat hari ini. Hari yang lega ☕');
  }
  if (d.dueToday.length) lines.push('', `<b>📅 Hari ini (${d.dueToday.length})</b>`, ...d.dueToday.slice(0, 15).map(line));
  if (d.overdue.length) lines.push('', `<b>⚠️ Terlewat (${d.overdue.length})</b>`, ...d.overdue.slice(0, 10).map(line));
  if (d.inboxCount) lines.push('', `📥 ${d.inboxCount} task di Inbox belum dikategorikan — /inbox`);
  return { text: lines.join('\n'), image: 'hello' };
}

export interface WeeklyData {
  doneCount: number;
  openCount: number;
  overdue: TaskDto[];
  /** Overdue tasks whose 3 nudges are used up. */
  stale: TaskDto[];
  inboxCount: number;
  projects: Map<number, ProjectDto>;
}

export function weeklyMessage(d: WeeklyData, ctx: Omit<Ctx, 'buttons'>): OutgoingMessage {
  const line = (t: TaskDto) => taskLine(t, ctx.timezone, ctx.now, d.projects);
  const lines = [
    '📊 <b>Rekap minggu ini</b>',
    '',
    `✅ Selesai: <b>${d.doneCount}</b>`,
    `⏳ Masih terbuka: <b>${d.openCount}</b>`,
    `⚠️ Lewat tenggat: <b>${d.overdue.length}</b>`,
    `📥 Inbox: <b>${d.inboxCount}</b>`,
  ];
  if (d.stale.length) {
    lines.push('', '<b>Sudah diingatkan 3× tapi belum selesai:</b>', ...d.stale.slice(0, 10).map(line));
    lines.push('', '<i>Selesaikan, jadwalkan ulang (/snooze), atau hapus (/del) supaya minggu depan lebih ringan.</i>');
  }
  if (d.inboxCount >= 5) lines.push('', `Inbox mulai menumpuk. Coba kategorikan dengan /edit &lt;id&gt; #project.`);
  lines.push('', d.doneCount > 0 ? `Kerja bagus minggu ini, ${d.doneCount} task beres! 🦉` : 'Minggu depan kita mulai lagi pelan-pelan 🦉');
  return { text: lines.join('\n'), image: d.doneCount > 0 ? 'done' : 'sleep' };
}
