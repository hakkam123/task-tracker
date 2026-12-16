import { createHash, randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import { and, eq, gt, lt } from 'drizzle-orm';
import type { UserDto } from '@tt/shared';
import type { Db } from '../../db/client.js';
import { DEFAULT_REMINDER_OFFSETS, sessions, settings, users, type UserRow } from '../../db/schema.js';
import { conflict } from '../../lib/errors.js';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

// A fixed hash to compare against when the email is unknown, so response time
// does not reveal which emails exist.
let dummyHash: Promise<string> | undefined;

export const toUserDto = (u: UserRow): UserDto => ({
  id: u.id,
  name: u.name,
  email: u.email,
  timezone: u.timezone,
});

export class AuthService {
  constructor(
    private readonly db: Db,
    private readonly sessionTtlDays: number,
  ) {}

  async createUser(input: { name: string; email: string; password: string; timezone?: string }) {
    const email = input.email.trim().toLowerCase();
    const existing = await this.db.query.users.findFirst({ where: eq(users.email, email) });
    if (existing) throw conflict(`User ${email} sudah ada`);
    const passwordHash = await hash(input.password);
    return this.db.transaction(async (tx) => {
      const [res] = await tx.insert(users).values({
        name: input.name.trim(),
        email,
        passwordHash,
        ...(input.timezone ? { timezone: input.timezone } : {}),
      });
      const userId = res.insertId;
      await tx.insert(settings).values({ userId, defaultReminderOffsets: DEFAULT_REMINDER_OFFSETS });
      const user = await tx.query.users.findFirst({ where: eq(users.id, userId) });
      return user!;
    });
  }

  async getUser(id: number): Promise<UserRow | undefined> {
    return this.db.query.users.findFirst({ where: eq(users.id, id) });
  }

  async setPassword(email: string, password: string) {
    const passwordHash = await hash(password);
    const [res] = await this.db
      .update(users)
      .set({ passwordHash })
      .where(eq(users.email, email.trim().toLowerCase()));
    return res.affectedRows > 0;
  }

  /** Returns the user when the credentials are valid, otherwise null. */
  async verifyCredentials(email: string, password: string): Promise<UserRow | null> {
    const user = await this.db.query.users.findFirst({ where: eq(users.email, email.trim().toLowerCase()) });
    if (!user) {
      dummyHash ??= hash('not-a-real-password');
      await verify(await dummyHash, password);
      return null;
    }
    return (await verify(user.passwordHash, password)) ? user : null;
  }

  async createSession(userId: number): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + this.sessionTtlDays * 86_400_000);
    await this.db.insert(sessions).values({ id: sha256(token), userId, expiresAt });
    return { token, expiresAt };
  }

  async userForSession(token: string): Promise<UserRow | null> {
    const rows = await this.db
      .select({ user: users })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.id, sha256(token)), gt(sessions.expiresAt, new Date())))
      .limit(1);
    return rows[0]?.user ?? null;
  }

  async destroySession(token: string) {
    await this.db.delete(sessions).where(eq(sessions.id, sha256(token)));
  }

  async purgeExpiredSessions() {
    await this.db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  }
}
