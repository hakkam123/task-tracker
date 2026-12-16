import { CHANNELS, type Channel } from '@tt/shared';
import type { ChannelAdapter, OutgoingMessage } from '../channels/channel.js';
import type { PairingService } from '../channels/pairing.service.js';

export class NoChatError extends Error {
  constructor() {
    super('Belum ada chat yang terhubung');
  }
}

/** Builds the message for a channel: with buttons, or with text hints where there are none. */
export type MessageBuilder = (supportsButtons: boolean) => OutgoingMessage;

/** Delivers to a user over the first channel that has a linked chat (Telegram first). */
export interface Notifier {
  deliver(userId: number, build: MessageBuilder): Promise<Channel>;
  /** Users with at least one linked chat on a running channel. */
  reachableUsers(): Promise<number[]>;
}

export class ChannelNotifier implements Notifier {
  constructor(
    private readonly adapters: ChannelAdapter[],
    private readonly pairing: PairingService,
  ) {}

  async deliver(userId: number, build: MessageBuilder): Promise<Channel> {
    for (const channel of CHANNELS) {
      const adapter = this.adapters.find((a) => a.channel === channel);
      if (!adapter) continue;
      const chats = await this.pairing.chatsOf(userId, channel);
      if (chats.length === 0) continue;
      const msg = build(adapter.supportsButtons);
      for (const chat of chats) await adapter.send(chat, msg);
      return channel;
    }
    throw new NoChatError();
  }

  async reachableUsers(): Promise<number[]> {
    return this.pairing.usersWithChats(this.adapters.map((a) => a.channel));
  }
}
