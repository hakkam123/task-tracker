import { createHash, randomInt } from 'node:crypto';
import { and, desc, eq, gt, inArray, isNotNull, isNull } from 'drizzle-orm';
import type { Channel } from '@tt/shared';
import type { Db } from '../../db/client.js';
import { channelIdentities, pairingCodes } from '../../db/schema.js';
import { notFound } from '../../lib/errors.js';
import { toIso } from '../../lib/time.js';

const CODE_TTL_MS = 10 * 60_000;
const MAX_FAILURES = 5;
const FAILURE_WINDOW_MS = 15 * 60_000;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export interface ChannelIdentityDto {
  id: number;
  channel: Channel;
  externalId: string;
  verifiedAt: string | null;
}

export class PairingService {
  /** Failed attempts per chat, to stop brute-forcing the 6-digit space. */
  private failures = new Map<string, number[]>();

  constructor(
    private readonly db: Db,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async createCode(userId: number, channel: Channel): Promise<{ code: string; expiresAt: string }> {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const expiresAt = new Date(this.now().getTime() + CODE_TTL_MS);
    // Only the newest code stays valid.
    await this.db
      .update(pairingCodes)
      .set({ usedAt: this.now() })
      .where(and(eq(pairingCodes.userId, userId), eq(pairingCodes.channel, channel), isNull(pairingCodes.usedAt)));
    await this.db.insert(pairingCodes).values({ userId, channel, codeHash: sha256(code), expiresAt });
    return { code, expiresAt: expiresAt.toISOString() };
  }

  isLockedOut(channel: Channel, externalId: string): boolean {
    const key = `${channel}:${externalId}`;
    const cutoff = this.now().getTime() - FAILURE_WINDOW_MS;
    const recent = (this.failures.get(key) ?? []).filter((t) => t > cutoff);
    this.failures.set(key, recent);
    return recent.length >= MAX_FAILURES;
  }

  /** Links the chat to the code's owner. Returns the user id, or null when the code is wrong. */
  async verify(channel: Channel, externalId: string, code: string): Promise<number | null> {
    if (this.isLockedOut(channel, externalId)) return null;
    const now = this.now();
    const row = await this.db.query.pairingCodes.findFirst({
      where: and(
        eq(pairingCodes.codeHash, sha256(code)),
        eq(pairingCodes.channel, channel),
        isNull(pairingCodes.usedAt),
        gt(pairingCodes.expiresAt, now),
      ),
    });
    if (!row) {
      const key = `${channel}:${externalId}`;
      this.failures.set(key, [...(this.failures.get(key) ?? []), now.getTime()]);
      return null;
    }
    await this.db.transaction(async (tx) => {
      await tx.update(pairingCodes).set({ usedAt: now }).where(eq(pairingCodes.id, row.id));
      // A chat belongs to one user; re-pairing moves it.
      await tx
        .delete(channelIdentities)
        .where(and(eq(channelIdentities.channel, channel), eq(channelIdentities.externalId, externalId)));
      await tx.insert(channelIdentities).values({ userId: row.userId, channel, externalId, verifiedAt: now });
    });
    this.failures.delete(`${channel}:${externalId}`);
    return row.userId;
  }

  /** The verified owner of a chat, or null. Unverified chats are ignored everywhere. */
  async userFor(channel: Channel, externalId: string): Promise<number | null> {
    const row = await this.db.query.channelIdentities.findFirst({
      where: and(
        eq(channelIdentities.channel, channel),
        eq(channelIdentities.externalId, externalId),
        isNotNull(channelIdentities.verifiedAt),
      ),
    });
    return row?.userId ?? null;
  }

  async list(userId: number): Promise<ChannelIdentityDto[]> {
    const rows = await this.db
      .select()
      .from(channelIdentities)
      .where(eq(channelIdentities.userId, userId))
      .orderBy(desc(channelIdentities.verifiedAt));
    return rows.map((r) => ({ id: r.id, channel: r.channel, externalId: r.externalId, verifiedAt: toIso(r.verifiedAt) }));
  }

  /** Verified chats of a user on one channel (used by reminders). */
  async chatsOf(userId: number, channel: Channel): Promise<string[]> {
    return (await this.list(userId)).filter((i) => i.channel === channel && i.verifiedAt).map((i) => i.externalId);
  }

  async usersWithChats(channels: Channel[]): Promise<number[]> {
    if (channels.length === 0) return [];
    const rows = await this.db
      .selectDistinct({ userId: channelIdentities.userId })
      .from(channelIdentities)
      .where(and(inArray(channelIdentities.channel, channels), isNotNull(channelIdentities.verifiedAt)));
    return rows.map((r) => r.userId);
  }

  async unlink(userId: number, id: number): Promise<void> {
    const [res] = await this.db
      .delete(channelIdentities)
      .where(and(eq(channelIdentities.id, id), eq(channelIdentities.userId, userId)));
    if (res.affectedRows === 0) throw notFound('Koneksi');
  }
}
