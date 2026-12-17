import { randomBytes } from 'node:crypto';
import {
  OPEN_STATUSES,
  parseSnooze,
  parseTaskText,
  type Channel,
  type Priority,
  type ProjectDto,
  type TaskDto,
  type UpdateTaskInput,
} from '@tt/shared';
import { AppError } from '../../lib/errors.js';
import { localDayBounds } from '../../lib/time.js';
import type { AuthService } from '../auth/auth.service.js';
import type { ActionResult, IncomingAction, IncomingMessage, OutgoingMessage } from '../channels/channel.js';
import type { PairingService } from '../channels/pairing.service.js';
import type { ProjectsService } from '../projects/projects.service.js';
import type { SettingsService } from '../settings/settings.service.js';
import type { TasksService } from '../tasks/tasks.service.js';
import { esc, formatDue, HELP_TEXT, taskButtons, taskCard, taskLine, taskReplyHint } from './format.js';
import type { LlmDraft, TaskLlm } from './llm.js';

export interface ChatDeps {
  auth: AuthService;
  tasks: TasksService;
  projects: ProjectsService;
  settings: SettingsService;
  pairing: PairingService;
  llm?: TaskLlm | null;
  now?: () => Date;
  log: { error(obj: object, msg: string): void };
}

interface Ctx {
  userId: number;
  timezone: string;
  autoCreateProjects: boolean;
  channel: Channel;
  externalId: string;
  buttons: boolean;
  now: Date;
}

interface Pending {
  token: string;
  userId: number;
  draft: LlmDraft & { notes: string | null };
  expiresAt: number;
}

/** Titles this long are usually a whole sentence; with the LLM on, it proposes a shorter one. */
const WORDY_TITLE_WORDS = 9;
const countWords = (s: string) => s.split(/\s+/).filter(Boolean).length;

const PENDING_TTL_MS = 15 * 60_000;
const LIST_LIMIT = 30;

const COMMAND_ALIASES: Record<string, string> = {
  start: 'start', help: 'help', bantuan: 'help', menu: 'help',
  today: 'today', hariini: 'today',
  list: 'list', daftar: 'list',
  overdue: 'overdue', telat: 'overdue',
  inbox: 'inbox',
  projects: 'projects', project: 'projects', proyek: 'projects',
  done: 'done', selesai: 'done',
  doing: 'doing', kerjakan: 'doing',
  snooze: 'snooze', tunda: 'snooze',
  edit: 'edit', ubah: 'edit',
  del: 'del', delete: 'del', hapus: 'del',
};
/** Commands that may be typed without "/" on every channel, because they need an id. */
const ID_COMMANDS = new Set(['done', 'doing', 'snooze', 'edit', 'del']);
/** Commands that may be typed without "/" only where there are no buttons (WhatsApp). */
const BARE_COMMANDS = new Set(['help', 'today', 'list', 'overdue', 'inbox', 'projects']);

const YES = /^(ya|y|iya|ok|oke|okay|simpan|benar|betul)$/i;
const NO = /^(tidak|nggak|gak|enggak|no|batal|salah)$/i;

export class ChatService {
  private pending = new Map<string, Pending>();
  private readonly now: () => Date;

  constructor(private readonly d: ChatDeps) {
    this.now = d.now ?? (() => new Date());
  }

  // ------------------------------------------------------------------ entry points

  async handleMessage(msg: IncomingMessage, supportsButtons: boolean): Promise<OutgoingMessage[]> {
    const text = msg.text.trim();
    if (!text) return [];
    try {
      const userId = await this.d.pairing.userFor(msg.channel, msg.externalId);
      if (!userId) return await this.handleUnpaired(msg, text);
      const ctx = await this.context(userId, msg.channel, msg.externalId, supportsButtons);

      const cmd = parseCommand(text, supportsButtons);
      if (cmd) return await this.runCommand(ctx, cmd.name, cmd.arg);

      const pending = this.getPending(ctx);
      if (pending && YES.test(text)) return [await this.savePending(ctx, pending)];
      if (pending && NO.test(text)) {
        this.pending.delete(this.key(ctx));
        return [{ text: 'Oke, dibatalkan. Coba tulis ulang dengan waktu yang lebih jelas ya.' }];
      }
      return await this.createFromText(ctx, text);
    } catch (err) {
      return [this.errorReply(err)];
    }
  }

  async handleAction(a: IncomingAction): Promise<ActionResult> {
    try {
      const userId = await this.d.pairing.userFor(a.channel, a.externalId);
      if (!userId) return { toast: 'Akun belum terhubung.' };
      const ctx = await this.context(userId, a.channel, a.externalId, true);
      const [kind, ref, arg] = a.data.split(':');
      const id = Number(ref);

      switch (kind) {
        case 'done':
        case 'doing': {
          const task = await this.d.tasks.setStatus(userId, id, kind, ctx.channel);
          return {
            toast: kind === 'done' ? 'Mantap, selesai! ✅' : 'Semangat! ▶️',
            edit: await this.taskMessage(ctx, task, kind === 'done' ? '🎉 Selesai!' : '▶️ Sedang dikerjakan'),
          };
        }
        case 'snz': {
          const until = parseSnooze(arg ?? '1h', { now: ctx.now, timezone: ctx.timezone });
          if (!until) return { toast: 'Waktu snooze tidak dikenal.' };
          const task = await this.d.tasks.snooze(userId, id, { until: until.toISOString() }, ctx.channel);
          const when = formatDue(until, ctx.timezone, ctx.now);
          return { toast: `Ditunda ke ${when}`, edit: await this.taskMessage(ctx, task, `⏰ Ditunda ke ${when}`) };
        }
        case 'llm': {
          const pending = this.getPending(ctx);
          if (!pending || pending.token !== arg) return { toast: 'Konfirmasi ini sudah kedaluwarsa.', edit: { text: '⌛ Kedaluwarsa. Kirim ulang pesannya ya.' } };
          if (ref === 'ok') return { toast: 'Tersimpan', edit: await this.savePending(ctx, pending) };
          this.pending.delete(this.key(ctx));
          return { toast: 'Dibatalkan', edit: { text: 'Oke, dibatalkan. Coba tulis ulang dengan waktu yang lebih jelas ya.' } };
        }
        default:
          return { toast: 'Aksi tidak dikenal.' };
      }
    } catch (err) {
      const reply = this.errorReply(err);
      return { toast: reply.text.replace(/<[^>]+>/g, '').slice(0, 190) };
    }
  }

  // ------------------------------------------------------------------ pairing

  private async handleUnpaired(msg: IncomingMessage, text: string): Promise<OutgoingMessage[]> {
    if (this.d.pairing.isLockedOut(msg.channel, msg.externalId)) return [];
    const code = /^(?:\/start\s+)?(\d{6})$/.exec(text)?.[1];
    if (code) {
      const userId = await this.d.pairing.verify(msg.channel, msg.externalId, code);
      if (!userId) {
        return [{ text: 'Kodenya salah atau sudah kedaluwarsa. Minta kode baru di web: <b>Settings → Hubungkan</b>.' }];
      }
      const user = await this.d.auth.getUser(userId);
      return [
        {
          image: 'done',
          text: [
            `🎉 Terhubung! Halo <b>${esc(user?.name ?? '')}</b>, aku <b>Azrael</b> 🦉`,
            '',
            'Mulai sekarang cukup kirim pesan untuk mencatat task, mis.',
            '<code>besok jam 3 sore kirim laporan #kerja !tinggi</code>',
            '',
            'Ketik /help untuk semua perintah.',
          ].join('\n'),
        },
      ];
    }
    if (/^\/(start|help)\b/i.test(text)) {
      return [
        {
          image: 'hello',
          text: [
            'Halo! Aku <b>Azrael</b> 🦉, penjaga task-mu.',
            '',
            'Akun ini belum terhubung. Buka web Task Tracker → <b>Settings → Hubungkan Telegram</b>, lalu kirim kode 6 digitnya ke sini.',
          ].join('\n'),
        },
      ];
    }
    // Messages from unknown chats are ignored.
    return [];
  }

  // ------------------------------------------------------------------ free text

  private async createFromText(ctx: Ctx, text: string): Promise<OutgoingMessage[]> {
    const projects = (await this.d.projects.list(ctx.userId)).map((p) => p.name);
    const r = parseTaskText(text, { now: ctx.now, timezone: ctx.timezone, knownProjects: projects });
    const unsure = (!r.ok && r.reason !== 'empty_title') || (r.ok && r.unparsedTemporal.length > 0);
    // A chatty message ("bakal ada ..., harus ...") makes a poor title: let the model tidy it.
    const wordy = r.ok && countWords(r.title) >= WORDY_TITLE_WORDS;

    if ((unsure || wordy) && this.d.llm) {
      const draft = await this.d.llm.parse(text, { now: ctx.now, timezone: ctx.timezone, projects });
      if (draft && r.ok && !unsure) {
        // Only the wording was the problem: what the rules read for sure stays.
        return [this.proposeDraft(ctx, {
          title: draft.title,
          dueAt: r.dueAt ?? draft.dueAt,
          project: r.project ?? draft.project,
          priority: r.priority ?? draft.priority,
        }, text)];
      }
      // Only ask when the model found something the rules did not.
      if (draft && (!r.ok || draft.dueAt)) return [this.proposeDraft(ctx, draft, text)];
    }
    if (!r.ok) return [{ text: `🤔 ${r.message}`, ...(r.reason === 'ambiguous' ? { image: 'confused' as const } : {}) }];
    return [await this.saveDraft(ctx, r, '🦉 Siap, dicatat!')];
  }

  private proposeDraft(ctx: Ctx, draft: LlmDraft, original: string): OutgoingMessage {
    const token = randomBytes(4).toString('hex');
    // The model's title is a summary, so the message as written is kept as the task's notes.
    const notes = draft.title.trim().toLowerCase() === original.trim().toLowerCase() ? null : original.trim();
    this.pending.set(this.key(ctx), {
      token,
      userId: ctx.userId,
      draft: { ...draft, notes },
      expiresAt: ctx.now.getTime() + PENDING_TTL_MS,
    });
    const lines = [
      '🦉 Aku bacanya begini, benar?',
      '',
      `<b>${esc(draft.title)}</b>`,
      draft.dueAt ? `📅 ${formatDue(draft.dueAt, ctx.timezone, ctx.now)}` : '📅 Tanpa tenggat',
      draft.project ? `📁 ${esc(draft.project)}` : '📥 Inbox',
    ];
    if (draft.priority === 'high') lines.push('🔥 Prioritas tinggi');
    if (draft.priority === 'low') lines.push('🌱 Prioritas rendah');
    if (!ctx.buttons) lines.push('', '<i>Balas "ya" untuk simpan atau "batal".</i>');
    return {
      text: lines.join('\n'),
      buttons: [[
        { text: '✅ Simpan', data: `llm:ok:${token}` },
        { text: '✖️ Batal', data: `llm:no:${token}` },
      ]],
    };
  }

  private async savePending(ctx: Ctx, p: Pending): Promise<OutgoingMessage> {
    this.pending.delete(this.key(ctx));
    return this.saveDraft(ctx, p.draft, '🦉 Siap, dicatat!');
  }

  private async saveDraft(
    ctx: Ctx,
    draft: { title: string; dueAt: Date | null; project: string | null; priority: Priority | null; notes?: string | null },
    heading: string,
  ): Promise<OutgoingMessage> {
    let project: ProjectDto | null = null;
    let projectCreated = false;
    let note = '';
    if (draft.project) {
      const found = await this.d.projects.findByName(ctx.userId, draft.project);
      if (found) project = await this.d.projects.get(ctx.userId, found.id);
      else if (ctx.autoCreateProjects) {
        project = await this.d.projects.create(ctx.userId, { name: draft.project });
        projectCreated = true;
      } else {
        note = `\n\n<i>Project #${esc(draft.project)} belum ada, jadi task masuk Inbox.</i>`;
      }
    }
    const task = await this.d.tasks.create(
      ctx.userId,
      {
        title: draft.title,
        notes: draft.notes ?? null,
        dueAt: draft.dueAt?.toISOString() ?? null,
        projectId: project?.id ?? null,
        priority: draft.priority ?? 'normal',
      },
      ctx.channel,
    );
    const card = taskCard(task, { timezone: ctx.timezone, project, projectCreated, now: ctx.now });
    return this.withActions(ctx, task, `${heading}\n${card}${note}`);
  }

  // ------------------------------------------------------------------ commands

  private async runCommand(ctx: Ctx, name: string, arg: string): Promise<OutgoingMessage[]> {
    const needId = () => {
      const m = /^#?(\d+)\b\s*([\s\S]*)$/.exec(arg);
      if (!m) throw new AppError(400, 'usage', `Sertakan ID task, mis. <code>/${name} 12</code>`);
      return { id: Number(m[1]), rest: m[2]!.trim() };
    };

    switch (name) {
      case 'start':
        return [{ image: 'hello', text: `Halo lagi! 🦉\n\n${HELP_TEXT}` }];
      case 'help':
        return [{ text: HELP_TEXT }];
      case 'today':
        return [await this.todayMessage(ctx)];
      case 'list': {
        let projectId: number | undefined;
        let label = 'Semua task terbuka';
        if (arg) {
          const p = await this.d.projects.findByName(ctx.userId, arg.replace(/^#/, ''));
          if (!p) return [{ text: `Project <b>${esc(arg)}</b> tidak ditemukan. Lihat /projects.` }];
          projectId = p.id;
          label = `📁 ${esc(p.name)}`;
        }
        const res = await this.d.tasks.list(ctx.userId, {
          status: [...OPEN_STATUSES],
          ...(projectId ? { project: projectId } : {}),
          sort: 'due',
          limit: LIST_LIMIT,
        });
        return [await this.listMessage(ctx, label, res.items, res.total, 'Tidak ada task terbuka. Santai dulu ☕')];
      }
      case 'overdue': {
        const res = await this.d.tasks.list(ctx.userId, { overdue: true, sort: 'due', limit: LIST_LIMIT });
        return [await this.listMessage(ctx, '⚠️ Lewat tenggat', res.items, res.total, 'Tidak ada yang terlewat. Keren! 🎉')];
      }
      case 'inbox': {
        const res = await this.d.tasks.list(ctx.userId, {
          project: 'inbox',
          status: [...OPEN_STATUSES],
          sort: 'created',
          limit: LIST_LIMIT,
        });
        return [await this.listMessage(ctx, '📥 Inbox', res.items, res.total, 'Inbox kosong ✨')];
      }
      case 'projects': {
        const list = await this.d.projects.list(ctx.userId);
        if (list.length === 0) return [{ text: 'Belum ada project. Tambahkan #nama di pesan task untuk membuatnya.' }];
        const lines = list.map((p) => `📁 <b>${esc(p.name)}</b> — ${p.doneCount}/${p.taskCount} selesai`);
        return [{ text: `<b>Project</b>\n\n${lines.join('\n')}\n\n<i>/list nama untuk melihat isinya</i>` }];
      }
      case 'done':
      case 'doing': {
        const { id } = needId();
        const task = await this.d.tasks.setStatus(ctx.userId, id, name, ctx.channel);
        return [await this.taskMessage(ctx, task, name === 'done' ? '🎉 Selesai! Mantap.' : '▶️ Oke, sedang dikerjakan.')];
      }
      case 'snooze': {
        const { id, rest } = needId();
        const until = parseSnooze(rest || '1h', { now: ctx.now, timezone: ctx.timezone });
        if (!until) return [{ text: 'Waktunya tidak kukenali. Contoh: <code>/snooze 12 1h</code>, <code>2d</code>, <code>besok</code>.' }];
        const task = await this.d.tasks.snooze(ctx.userId, id, { until: until.toISOString() }, ctx.channel);
        return [await this.taskMessage(ctx, task, `⏰ Ditunda ke ${formatDue(until, ctx.timezone, ctx.now)}`)];
      }
      case 'edit': {
        const { id, rest } = needId();
        if (!rest) return [{ text: 'Tulis teks barunya, mis. <code>/edit 12 jumat jam 10 kirim revisi</code>' }];
        const r = parseTaskText(rest, { now: ctx.now, timezone: ctx.timezone });
        if (!r.ok) return [{ text: `🤔 ${r.message}` }];
        const patch: UpdateTaskInput = { title: r.title };
        if (r.dueAt) patch.dueAt = r.dueAt.toISOString();
        if (r.priority) patch.priority = r.priority;
        if (r.project) {
          const p =
            (await this.d.projects.findByName(ctx.userId, r.project)) ??
            (ctx.autoCreateProjects ? await this.d.projects.create(ctx.userId, { name: r.project }) : null);
          if (p) patch.projectId = p.id;
        }
        const task = await this.d.tasks.update(ctx.userId, id, patch, ctx.channel);
        return [await this.taskMessage(ctx, task, '✏️ Diperbarui.')];
      }
      case 'del': {
        const { id } = needId();
        const task = await this.d.tasks.get(ctx.userId, id);
        await this.d.tasks.remove(ctx.userId, id);
        return [{ text: `🗑️ Task <b>#${id} ${esc(task.title)}</b> dihapus.` }];
      }
      default:
        return [{ text: 'Perintah tidak dikenal. Ketik /help.' }];
    }
  }

  private async todayMessage(ctx: Ctx): Promise<OutgoingMessage> {
    const day = localDayBounds(ctx.now, ctx.timezone);
    const { items } = await this.d.tasks.list(ctx.userId, {
      status: [...OPEN_STATUSES],
      dueTo: day.end.toISOString(),
      sort: 'due',
      limit: 50,
    });
    const overdue = items.filter((t) => new Date(t.dueAt!) < ctx.now);
    const today = items.filter((t) => new Date(t.dueAt!) >= ctx.now);
    const inbox = (await this.d.tasks.list(ctx.userId, { project: 'inbox', status: [...OPEN_STATUSES], limit: 1 })).total;
    const projects = await this.projectMap(ctx.userId);

    const parts = [`<b>📋 ${localLabel(ctx)}</b>`];
    if (today.length === 0 && overdue.length === 0) parts.push('', 'Tidak ada tenggat hari ini 🎉');
    if (today.length) parts.push('', ...today.map((t) => taskLine(t, ctx.timezone, ctx.now, projects)));
    if (overdue.length) parts.push('', `<b>⚠️ Terlewat (${overdue.length})</b>`, ...overdue.map((t) => taskLine(t, ctx.timezone, ctx.now, projects)));
    if (inbox) parts.push('', `📥 ${inbox} task di Inbox belum dikategorikan — /inbox`);
    return { text: parts.join('\n') };
  }

  private async listMessage(ctx: Ctx, label: string, items: TaskDto[], total: number, empty: string): Promise<OutgoingMessage> {
    if (items.length === 0) return { text: `<b>${label}</b>\n\n${empty}` };
    const projects = await this.projectMap(ctx.userId);
    const more = total > items.length ? `\n\n<i>…dan ${total - items.length} lagi (lihat di web)</i>` : '';
    return {
      text: `<b>${label}</b> (${total})\n\n${items.map((t) => taskLine(t, ctx.timezone, ctx.now, projects)).join('\n')}${more}`,
    };
  }

  // ------------------------------------------------------------------ helpers

  private async taskMessage(ctx: Ctx, task: TaskDto, heading: string): Promise<OutgoingMessage> {
    const project = task.projectId ? ((await this.projectMap(ctx.userId)).get(task.projectId) ?? null) : null;
    return this.withActions(ctx, task, `${heading}\n${taskCard(task, { timezone: ctx.timezone, project, now: ctx.now })}`);
  }

  private withActions(ctx: Ctx, task: TaskDto, text: string): OutgoingMessage {
    if (!ctx.buttons) return { text: text + taskReplyHint(task) };
    const buttons = taskButtons(task);
    return buttons.length ? { text, buttons } : { text };
  }

  private async projectMap(userId: number) {
    return new Map((await this.d.projects.list(userId, true)).map((p) => [p.id, p]));
  }

  private async context(userId: number, channel: Channel, externalId: string, buttons: boolean): Promise<Ctx> {
    const s = await this.d.settings.get(userId);
    return {
      userId,
      timezone: s.timezone,
      autoCreateProjects: s.autoCreateProjects,
      channel,
      externalId,
      buttons,
      now: this.now(),
    };
  }

  private key(ctx: Ctx) {
    return `${ctx.channel}:${ctx.externalId}`;
  }

  private getPending(ctx: Ctx): Pending | undefined {
    const p = this.pending.get(this.key(ctx));
    if (!p) return undefined;
    if (p.expiresAt < ctx.now.getTime() || p.userId !== ctx.userId) {
      this.pending.delete(this.key(ctx));
      return undefined;
    }
    return p;
  }

  private errorReply(err: unknown): OutgoingMessage {
    if (err instanceof AppError) return { text: err.statusCode === 404 ? `🔍 ${err.message}.` : `⚠️ ${err.message}` };
    this.d.log.error({ err }, 'chat handler failed');
    return { text: 'Maaf, ada error di server 😵. Coba lagi sebentar lagi.' };
  }
}

function localLabel(ctx: Ctx) {
  return new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', timeZone: ctx.timezone }).format(ctx.now);
}

export function parseCommand(text: string, supportsButtons: boolean): { name: string; arg: string } | null {
  const slash = /^\/([a-z]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(text);
  if (slash) {
    const name = COMMAND_ALIASES[slash[1]!.toLowerCase()];
    return { name: name ?? 'unknown', arg: (slash[2] ?? '').trim() };
  }
  const bare = /^([a-z]+)(?:\s+([\s\S]*))?$/i.exec(text);
  if (!bare) return null;
  const name = COMMAND_ALIASES[bare[1]!.toLowerCase()];
  const arg = (bare[2] ?? '').trim();
  if (!name) return null;
  if (ID_COMMANDS.has(name) && /^#?\d+\b/.test(arg)) return { name, arg };
  if (!supportsButtons && BARE_COMMANDS.has(name) && (arg === '' || name === 'list')) return { name, arg };
  return null;
}
