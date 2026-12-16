import type { Channel } from '@tt/shared';

/** Mascot images the bot can attach (see assets/mascot). */
export type MascotPose = 'hello' | 'remind' | 'done' | 'sleep' | 'confused' | 'avatar';

export interface Button {
  text: string;
  /** Opaque action payload, max 64 bytes (Telegram limit). */
  data: string;
}

/**
 * A channel-neutral message. `text` uses a tiny HTML subset (<b>, <i>, <code>)
 * that each adapter converts to its own formatting.
 */
export interface OutgoingMessage {
  text: string;
  buttons?: Button[][];
  image?: MascotPose;
}

export interface IncomingMessage {
  channel: Channel;
  /** Chat id (Telegram) or phone number (WhatsApp). */
  externalId: string;
  text: string;
  displayName?: string;
}

export interface IncomingAction {
  channel: Channel;
  externalId: string;
  data: string;
}

export interface ActionResult {
  /** Short pop-up text (Telegram callback answer). */
  toast?: string;
  /** Replace the message the button was on. */
  edit?: OutgoingMessage;
  /** Send an extra message. */
  reply?: OutgoingMessage;
}

export interface ChannelHandlers {
  onMessage(msg: IncomingMessage): Promise<OutgoingMessage[]>;
  onAction(action: IncomingAction): Promise<ActionResult>;
}

/** Task logic never imports Telegram/WhatsApp code: it only sees this. */
export interface ChannelAdapter {
  readonly channel: Channel;
  readonly supportsButtons: boolean;
  /** Registers handlers and starts receiving (long polling, webhook, socket...). */
  start(handlers: ChannelHandlers): Promise<void>;
  stop(): Promise<void>;
  send(externalId: string, msg: OutgoingMessage): Promise<void>;
}
