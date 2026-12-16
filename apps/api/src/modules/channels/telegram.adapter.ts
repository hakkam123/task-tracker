import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bot, GrammyError, InlineKeyboard, InputFile } from 'grammy';
import type { Button, ChannelAdapter, ChannelHandlers, MascotPose, OutgoingMessage } from './channel.js';

interface Log {
  info(obj: object | string, msg?: string): void;
  warn(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
}

const CAPTION_LIMIT = 1024;

/** Finds assets/mascot both from src (tsx) and dist (bundled). */
export function mascotDir(): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, '../assets/mascot'),
    path.resolve(here, '../../assets/mascot'),
    path.resolve(here, '../../../assets/mascot'),
  ];
  return candidates.find((p) => existsSync(path.join(p, 'hello.png'))) ?? null;
}

const keyboard = (rows?: Button[][]) => {
  if (!rows?.length) return undefined;
  const kb = new InlineKeyboard();
  rows.forEach((row, i) => {
    row.forEach((b) => kb.text(b.text, b.data));
    if (i < rows.length - 1) kb.row();
  });
  return kb;
};

export class TelegramAdapter implements ChannelAdapter {
  readonly channel = 'telegram' as const;
  readonly supportsButtons = true;
  private readonly bot: Bot;
  private readonly images: string | null;

  constructor(
    token: string,
    private readonly log: Log,
  ) {
    this.bot = new Bot(token);
    this.images = mascotDir();
  }

  async start(handlers: ChannelHandlers): Promise<void> {
    const bot = this.bot;
    try {
      await bot.init(); // validates the token
    } catch (err) {
      // A bad token should not take the web API down with it.
      this.log.error({ err }, 'telegram bot disabled: token rejected or Telegram unreachable');
      return;
    }

    bot.on('message:text', async (ctx) => {
      if (ctx.chat.type !== 'private') return; // personal bot: ignore groups
      await ctx.replyWithChatAction('typing').catch(() => undefined);
      const replies = await handlers.onMessage({
        channel: 'telegram',
        externalId: String(ctx.chat.id),
        text: ctx.message.text,
        displayName: ctx.from?.first_name,
      });
      for (const r of replies) await this.send(String(ctx.chat.id), r);
    });

    bot.on('callback_query:data', async (ctx) => {
      const chatId = ctx.chat?.id ?? ctx.from.id;
      const res = await handlers.onAction({ channel: 'telegram', externalId: String(chatId), data: ctx.callbackQuery.data });
      await ctx.answerCallbackQuery(res.toast ? { text: res.toast } : undefined).catch(() => undefined);
      if (res.edit) {
        try {
          await ctx.editMessageText(res.edit.text, { parse_mode: 'HTML', reply_markup: keyboard(res.edit.buttons) });
        } catch (err) {
          // "message is not modified" or a photo message: fall back to a new message.
          if (!(err instanceof GrammyError && err.description.includes('not modified'))) {
            await this.send(String(chatId), res.edit);
          }
        }
      }
      if (res.reply) await this.send(String(chatId), res.reply);
    });

    bot.catch((err) => this.log.error({ err: err.error }, 'telegram update failed'));

    await bot.api
      .setMyCommands([
      { command: 'today', description: 'Task hari ini & yang terlewat' },
      { command: 'list', description: 'Semua task terbuka [project]' },
      { command: 'overdue', description: 'Task lewat tenggat' },
      { command: 'inbox', description: 'Task tanpa project' },
      { command: 'projects', description: 'Daftar project' },
      { command: 'done', description: '<id> tandai selesai' },
      { command: 'doing', description: '<id> tandai sedang dikerjakan' },
      { command: 'snooze', description: '<id> <1h|2d|besok> tunda' },
      { command: 'edit', description: '<id> <teks baru>' },
      { command: 'del', description: '<id> hapus task' },
      { command: 'help', description: 'Bantuan' },
      ])
      .catch((err) => this.log.warn({ err }, 'setMyCommands failed'));

    // Long polling: no public URL needed. Not awaited: it runs until stop().
    void bot
      .start({
        onStart: (me) => this.log.info({ username: me.username }, 'telegram bot polling'),
        allowed_updates: ['message', 'callback_query'],
      })
      .catch((err) => this.log.error({ err }, 'telegram polling stopped'));
  }

  async stop(): Promise<void> {
    if (this.bot.isRunning()) await this.bot.stop();
  }

  async send(externalId: string, msg: OutgoingMessage): Promise<void> {
    const chatId = Number(externalId);
    const reply_markup = keyboard(msg.buttons);
    const media = msg.image ? this.media(msg.image) : null;
    if (media && msg.text.length <= CAPTION_LIMIT) {
      await this.sendMedia(chatId, media, { caption: msg.text, parse_mode: 'HTML', reply_markup });
      return;
    }
    if (media) await this.sendMedia(chatId, media, {});
    await this.bot.api.sendMessage(chatId, msg.text, {
      parse_mode: 'HTML',
      reply_markup,
      link_preview_options: { is_disabled: true },
    });
  }

  /** Telegram file ids of mascot media already uploaded: re-sending an id is instant and free. */
  private readonly fileIds = new Map<string, string>();

  private async sendMedia(
    chatId: number,
    media: { file: string; kind: 'animation' | 'photo' },
    extra: { caption?: string; parse_mode?: 'HTML'; reply_markup?: InlineKeyboard },
  ) {
    const input = this.fileIds.get(media.file) ?? new InputFile(media.file);
    if (media.kind === 'animation') {
      const sent = await this.bot.api.sendAnimation(chatId, input, extra);
      if (sent.animation) this.fileIds.set(media.file, sent.animation.file_id);
      else if (sent.document) this.fileIds.set(media.file, sent.document.file_id);
    } else {
      const sent = await this.bot.api.sendPhoto(chatId, input, extra);
      const best = sent.photo.at(-1);
      if (best) this.fileIds.set(media.file, best.file_id);
    }
  }

  /** Animated GIF when the pose has one, otherwise the still card. */
  private media(pose: MascotPose): { file: string; kind: 'animation' | 'photo' } | null {
    if (!this.images) return null;
    const gif = path.join(this.images, `${pose}.gif`);
    if (existsSync(gif)) return { file: gif, kind: 'animation' };
    const png = path.join(this.images, `${pose}.png`);
    return existsSync(png) ? { file: png, kind: 'photo' } : null;
  }
}
