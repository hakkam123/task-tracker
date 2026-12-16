import { eq } from 'drizzle-orm';
import { DateTime } from 'luxon';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServices, type Services } from '../src/app.js';
import { reminders, tasks as tasksTable } from '../src/db/schema.js';
import type { ChannelAdapter, OutgoingMessage } from '../src/modules/channels/channel.js';
import { ChatService } from '../src/modules/chat/chat.service.js';
import { ChannelNotifier, NoChatError, type MessageBuilder, type Notifier } from '../src/modules/reminders/notifier.js';
import { planReminders } from '../src/modules/reminders/planner.js';
import { MAX_ATTEMPTS, ReminderWorker, STALE_CLAIM_MS } from '../src/modules/reminders/worker.js';
import { createTestApp, resetDb, TEST_PASSWORD, testConfig, type TestContext } from './helpers.js';

const TZ = 'Asia/Jakarta';
const local = (iso: string) => DateTime.fromISO(iso, { zone: TZ }).toJSDate();
const fmt = (d: Date) => DateTime.fromJSDate(d, { zone: TZ }).toFormat('yyyy-MM-dd HH:mm');

let clock = local('2026-12-16T10:00'); // Rabu
const now = () => clock;
const at = (iso: string) => {
  clock = local(iso);
};
const advance = (ms: number) => {
  clock = new Date(clock.getTime() + ms);
};
const MIN = 60_000;

class FakeNotifier implements Notifier {
  sent: { userId: number; msg: OutgoingMessage }[] = [];
  failTimes = 0;
  noChat = false;
  buttons = true;
  constructor(private readonly users: () => number[]) {}
  async deliver(userId: number, build: MessageBuilder) {
    if (this.noChat) throw new NoChatError();
    if (this.failTimes > 0) {
      this.failTimes--;
      throw new Error('Telegram tidak bisa dihubungi');
    }
    this.sent.push({ userId, msg: build(this.buttons) });
    return 'telegram' as const;
  }
  async reachableUsers() {
    return this.users();
  }
  taskIds() {
    return this.sent.map((s) => Number(/#(\d+)/.exec(s.msg.text)?.[1]));
  }
}

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

let ctx: TestContext;
let services: Services;
let userId: number;
let notifier: FakeNotifier;

beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => ctx.close());
beforeEach(async () => {
  at('2026-12-16T10:00');
  await resetDb(ctx.db);
  services = createServices(ctx.db, testConfig(), now);
  userId = (await services.auth.createUser({ name: 'Hakkam', email: 'h@example.com', password: TEST_PASSWORD })).id;
  notifier = new FakeNotifier(() => [userId]);
  // Push the daily digest out of the way unless a test wants it.
  await services.settings.update(userId, { dailyDigestTime: '23:59' });
});

const makeWorker = (n: Notifier = notifier) => new ReminderWorker({ db: ctx.db, ...services, notifier: n, now, log });
const rows = async (taskId?: number) =>
  (await ctx.db.select().from(reminders).where(taskId ? eq(reminders.taskId, taskId) : undefined)).sort(
    (a, b) => a.remindAt.getTime() - b.remindAt.getTime(),
  );
const newTask = (title: string, dueLocal: string | null, extra: object = {}) =>
  services.tasks.create(userId, { title, dueAt: dueLocal ? local(dueLocal).toISOString() : null, ...extra });

// ====================================================================== planner

describe('planReminders (pure)', () => {
  const offsets = [
    { type: 'day_before_at' as const, time: '09:00' },
    { type: 'before' as const, minutes: 60 },
  ];
  const plan = (dueLocal: string | null, status = 'todo' as const) =>
    planReminders({ status, dueAt: dueLocal ? local(dueLocal) : null }, offsets, TZ, clock).map(
      (p) => `${p.kind} ${fmt(p.remindAt)}`,
    );

  it('plans offsets plus three overdue nudges', () => {
    expect(plan('2026-12-18T15:00')).toEqual([
      'before_due 2026-12-17 09:00',
      'before_due 2026-12-18 14:00',
      'overdue 2026-12-19 15:00',
      'overdue 2026-12-20 15:00',
      'overdue 2026-12-21 15:00',
    ]);
  });

  it('skips offsets already in the past', () => {
    expect(plan('2026-12-17T15:00')[0]).toBe('before_due 2026-12-17 14:00');
  });

  it('reminds at the due time when every offset is already past', () => {
    expect(plan('2026-12-16T10:30')[0]).toBe('custom 2026-12-16 10:30');
  });

  it('plans nothing for tasks without due or closed tasks', () => {
    expect(plan(null)).toEqual([]);
    expect(planReminders({ status: 'done', dueAt: local('2026-12-18T15:00') }, offsets, TZ, clock)).toEqual([]);
  });

  it('only remaining nudges for a task already overdue', () => {
    expect(plan('2026-12-15T02:00')).toEqual(['overdue 2026-12-17 02:00', 'overdue 2026-12-18 02:00']);
  });

  it('merges offsets that land on the same minute', () => {
    const r = planReminders(
      { status: 'todo', dueAt: local('2026-12-18T10:00') },
      [{ type: 'before', minutes: 60 }, { type: 'day_before_at', time: '09:00' }, { type: 'before', minutes: 60 }],
      TZ,
      clock,
    );
    expect(r.filter((p) => p.kind === 'before_due')).toHaveLength(2);
  });
});

describe('ReminderPlanner (on task changes)', () => {
  it('creates reminders with the task, using the user offsets', async () => {
    await services.settings.update(userId, { defaultReminderOffsets: [{ type: 'before', minutes: 30 }] });
    const t = await newTask('x', '2026-12-18T15:00');
    expect((await rows(t.id)).map((r) => `${r.kind} ${fmt(r.remindAt)}`)).toEqual([
      'before_due 2026-12-18 14:30',
      'overdue 2026-12-19 15:00',
      'overdue 2026-12-20 15:00',
      'overdue 2026-12-21 15:00',
    ]);
  });

  it('done removes pending reminders; reopening plans them again', async () => {
    const t = await newTask('x', '2026-12-18T15:00');
    await services.tasks.setStatus(userId, t.id, 'done');
    expect(await rows(t.id)).toHaveLength(0);
    await services.tasks.setStatus(userId, t.id, 'todo');
    expect(await rows(t.id)).toHaveLength(5);
  });

  it('changing the due date re-plans', async () => {
    const t = await newTask('x', '2026-12-18T15:00');
    await services.tasks.update(userId, t.id, { dueAt: local('2026-12-25T10:00').toISOString() });
    expect(fmt((await rows(t.id))[0]!.remindAt)).toBe('2026-12-24 09:00');
  });

  it('snooze 1h gets a reminder at the new due time', async () => {
    const t = await newTask('x', '2026-12-16T09:00');
    await services.tasks.snooze(userId, t.id, { duration: '1h' });
    const r = await rows(t.id);
    expect(r[0]).toMatchObject({ kind: 'custom' });
    expect(fmt(r[0]!.remindAt)).toBe('2026-12-16 11:00');
  });

  it('removing the due date removes reminders; deleting the task too', async () => {
    const t = await newTask('x', '2026-12-18T15:00');
    await services.tasks.update(userId, t.id, { dueAt: null });
    expect(await rows(t.id)).toHaveLength(0);
    const u = await newTask('y', '2026-12-18T15:00');
    await services.tasks.remove(userId, u.id);
    expect(await rows(u.id)).toHaveLength(0);
  });

  it('a title edit keeps the same schedule', async () => {
    const t = await newTask('x', '2026-12-18T15:00');
    const before = (await rows(t.id)).map((r) => r.remindAt.getTime());
    await services.tasks.update(userId, t.id, { title: 'y' });
    expect((await rows(t.id)).map((r) => r.remindAt.getTime())).toEqual(before);
  });
});

// ====================================================================== worker

describe('ReminderWorker: delivery', () => {
  it('sends due reminders once, marks them sent and logs a "reminded" event', async () => {
    const t = await newTask('kirim laporan', '2026-12-16T12:00');
    await newTask('nanti saja', '2026-12-20T12:00');
    at('2026-12-16T11:00');
    const worker = makeWorker();
    const stats = await worker.tick();
    expect(stats?.sent).toBe(1);
    expect(notifier.taskIds()).toEqual([t.id]);
    const msg = notifier.sent[0]!.msg;
    expect(msg.text).toContain('tenggat 1 jam lagi');
    expect(msg.buttons!.flat().map((b) => b.data)).toEqual([`done:${t.id}`, `doing:${t.id}`, `snz:${t.id}:1h`, `snz:${t.id}:besok`]);

    const sent = (await rows(t.id)).find((r) => r.sentAt);
    expect(sent).toMatchObject({ attempts: 1, error: null, channel: 'telegram' });
    expect((await services.tasks.events(userId, t.id)).at(-1)).toMatchObject({ type: 'reminded', payload: { kind: 'before_due' } });

    await worker.tick();
    expect(notifier.sent).toHaveLength(1);
  });

  it('labels overdue nudges', async () => {
    const t = await newTask('x', '2026-12-16T12:00');
    at('2026-12-17T12:01');
    await makeWorker().tick();
    const texts = notifier.sent.filter((s) => s.msg.text.includes(`#${t.id}`)).map((s) => s.msg.text);
    expect(texts.at(-1)).toMatch(/Masih belum selesai.*pengingat 1\/3/s);
  });

  it('M3 acceptance: a restart mid-queue sends every reminder exactly once', async () => {
    const ids: number[] = [];
    for (let i = 0; i < 6; i++) ids.push((await newTask(`t${i}`, '2026-12-16T10:30')).id);
    at('2026-12-16T10:31');

    // Process A: delivers one reminder, then claims two more and "crashes" before sending them.
    const a = makeWorker();
    const queue = await a.dueIds();
    expect(queue).toHaveLength(6);
    expect(await a.claim(queue[0]!)).toBe(true);
    await a.deliver(queue[0]!);
    expect(await a.claim(queue[1]!)).toBe(true);
    expect(await a.claim(queue[2]!)).toBe(true);
    // --- crash: process A is gone, its two claims are left in the DB ---

    // Process B starts right away: it must not touch A's fresh claims, but sends the rest.
    const b = makeWorker();
    await b.tick();
    expect(notifier.sent).toHaveLength(4);

    // After the stale-claim timeout, B picks up what A left behind.
    advance(STALE_CLAIM_MS + MIN);
    const stats = await b.tick();
    expect(stats?.released).toBe(2);

    const counts = new Map<number, number>();
    for (const id of notifier.taskIds()) counts.set(id, (counts.get(id) ?? 0) + 1);
    expect([...counts.keys()].sort()).toEqual([...ids].sort());
    expect([...counts.values()].every((n) => n === 1)).toBe(true);
    expect((await rows()).filter((r) => r.kind === 'custom' && !r.sentAt)).toHaveLength(0);

    // And a further restart sends nothing more.
    await makeWorker().tick();
    expect(notifier.sent).toHaveLength(6);
  });

  it('two workers running at the same time never double-send', async () => {
    for (let i = 0; i < 10; i++) await newTask(`t${i}`, '2026-12-16T10:30');
    at('2026-12-16T10:31');
    await Promise.all([makeWorker().tick(), makeWorker().tick(), makeWorker().tick()]);
    const ids = notifier.taskIds();
    expect(ids).toHaveLength(10);
    expect(new Set(ids).size).toBe(10);
  });

  it('retries with backoff and succeeds', async () => {
    const t = await newTask('x', '2026-12-16T10:30');
    at('2026-12-16T10:31');
    notifier.failTimes = 2;
    const w = makeWorker();

    await w.tick();
    let r = (await rows(t.id))[0]!;
    expect(r).toMatchObject({ attempts: 1, sentAt: null, claimedAt: null, error: 'Telegram tidak bisa dihubungi' });
    expect(fmt(r.remindAt)).toBe('2026-12-16 10:32');

    await w.tick(); // not yet time to retry
    expect((await rows(t.id))[0]!.attempts).toBe(1);

    advance(MIN);
    await w.tick();
    r = (await rows(t.id))[0]!;
    expect(r.attempts).toBe(2);
    expect(fmt(r.remindAt)).toBe('2026-12-16 10:37');

    advance(5 * MIN);
    await w.tick();
    r = (await rows(t.id))[0]!;
    expect(r).toMatchObject({ attempts: 3, error: null });
    expect(r.sentAt).not.toBeNull();
    expect(notifier.sent).toHaveLength(1);
  });

  it(`gives up after ${MAX_ATTEMPTS} attempts and keeps the error`, async () => {
    const t = await newTask('x', '2026-12-16T10:30');
    at('2026-12-16T10:31');
    notifier.failTimes = 99;
    const w = makeWorker();
    for (let i = 0; i < 6; i++) {
      await w.tick();
      advance(20 * MIN);
    }
    const r = (await rows(t.id))[0]!;
    expect(r).toMatchObject({ attempts: MAX_ATTEMPTS, sentAt: null, error: 'Telegram tidak bisa dihubungi' });
    expect(await w.dueIds()).not.toContain(r.id);
  });

  it('does not retry when the user has no linked chat', async () => {
    const t = await newTask('x', '2026-12-16T10:30');
    at('2026-12-16T10:31');
    notifier.noChat = true;
    await makeWorker().tick();
    expect((await rows(t.id))[0]).toMatchObject({ attempts: MAX_ATTEMPTS, error: 'Belum ada chat yang terhubung' });
  });

  it('skips reminders of tasks closed in the meantime', async () => {
    const t = await newTask('x', '2026-12-16T10:30');
    // Close it behind the planner's back (e.g. a race between processes).
    await ctx.db.update(tasksTable).set({ status: 'done' }).where(eq(tasksTable.id, t.id));
    at('2026-12-16T10:31');
    expect((await makeWorker().tick())?.skipped).toBe(1);
    expect(notifier.sent).toHaveLength(0);
    expect((await rows(t.id))[0]!.error).toMatch(/ditutup/);
  });

  it('defers reminders falling in quiet hours to their end', async () => {
    await services.settings.update(userId, { quietHours: { start: '22:00', end: '06:00' } });
    at('2026-12-16T21:00');
    const t = await newTask('x', '2026-12-16T23:00');
    at('2026-12-16T23:00');
    expect((await makeWorker().tick())?.deferred).toBe(1);
    expect(notifier.sent).toHaveLength(0);
    expect(fmt((await rows(t.id))[0]!.remindAt)).toBe('2026-12-17 06:00');

    at('2026-12-17T06:00');
    await makeWorker().tick();
    expect(notifier.taskIds()).toEqual([t.id]);
  });

  it('buttons on a reminder work straight away (Done from the reminder)', async () => {
    const chat = new ChatService({ ...services, now, log });
    const { code } = await services.pairing.createCode(userId, 'telegram');
    await chat.handleMessage({ channel: 'telegram', externalId: '555', text: code }, true);
    const t = await newTask('x', '2026-12-16T10:30');
    at('2026-12-16T10:31');
    await makeWorker().tick();
    const done = notifier.sent[0]!.msg.buttons![0]![0]!;
    const res = await chat.handleAction({ channel: 'telegram', externalId: '555', data: done.data });
    expect(res.toast).toMatch(/selesai/i);
    expect((await services.tasks.get(userId, t.id)).status).toBe('done');
    // Its later overdue nudges are gone too.
    expect((await rows(t.id)).filter((r) => !r.sentAt)).toHaveLength(0);
  });
});

describe('ChannelNotifier', () => {
  const fakeAdapter = (channel: 'telegram' | 'whatsapp', supportsButtons: boolean) => {
    const sent: { to: string; msg: OutgoingMessage }[] = [];
    const adapter: ChannelAdapter = {
      channel,
      supportsButtons,
      start: async () => undefined,
      stop: async () => undefined,
      send: async (to, msg) => {
        sent.push({ to, msg });
      },
    };
    return { adapter, sent };
  };

  it('prefers Telegram and falls back to WhatsApp with text hints', async () => {
    const tg = fakeAdapter('telegram', true);
    const wa = fakeAdapter('whatsapp', false);
    const n = new ChannelNotifier([tg.adapter, wa.adapter], services.pairing);
    const t = await newTask('x', '2026-12-16T10:30');
    at('2026-12-16T10:31');

    await expect(makeWorker(n).tick()).resolves.toMatchObject({ failed: 1 }); // no chat linked yet
    expect((await rows(t.id))[0]!.error).toMatch(/Belum ada chat/);

    const { code } = await services.pairing.createCode(userId, 'whatsapp');
    await services.pairing.verify('whatsapp', '628123', code);
    const u = await newTask('y', '2026-12-16T10:45');
    at('2026-12-16T10:46');
    await makeWorker(n).tick();
    expect(tg.sent).toHaveLength(0);
    expect(wa.sent[0]!.to).toBe('628123');
    expect(wa.sent[0]!.msg.text).toContain(`done ${u.id}`);
    expect(wa.sent[0]!.msg.buttons).toBeUndefined();

    const { code: c2 } = await services.pairing.createCode(userId, 'telegram');
    await services.pairing.verify('telegram', '777', c2);
    expect(await n.reachableUsers()).toEqual([userId]);
  });
});

// ====================================================================== digests

describe('daily digest', () => {
  beforeEach(async () => {
    await services.settings.update(userId, { dailyDigestTime: '07:00' });
    at('2026-12-16T06:00');
    const kerja = await services.projects.create(userId, { name: 'Kerja' });
    await newTask('rapat tim', '2026-12-16T14:00', { projectId: kerja.id });
    await newTask('bayar listrik', '2026-12-14T09:00');
    await newTask('ide aplikasi', null);
    notifier.sent = [];
  });
  const digests = () => notifier.sent.filter((s) => s.msg.text.includes('Selamat'));

  it('is sent once at the digest time with today, overdue and Inbox', async () => {
    at('2026-12-16T06:59');
    await makeWorker().tick();
    expect(digests()).toHaveLength(0);

    at('2026-12-16T07:00');
    const stats = await makeWorker().tick();
    expect(stats?.digests).toBe(1);
    const d = digests()[0]!.msg;
    expect(d.image).toBe('hello');
    expect(d.text).toContain('Selamat pagi, Hakkam');
    expect(d.text).toContain('Rabu, 16 Desember');
    expect(d.text).toContain('Hari ini (1)');
    expect(d.text).toContain('rapat tim');
    expect(d.text).toContain('Terlewat (1)');
    expect(d.text).toContain('bayar listrik');
    expect(d.text).toMatch(/2 task di Inbox/);

    // Same day, even after a restart: not again.
    at('2026-12-16T09:00');
    await makeWorker().tick();
    expect(digests()).toHaveLength(1);

    at('2026-12-17T07:05');
    await makeWorker().tick();
    expect(digests()).toHaveLength(2);
  });

  it('waits for the end of quiet hours', async () => {
    await services.settings.update(userId, { quietHours: { start: '22:00', end: '08:00' } });
    at('2026-12-16T07:30');
    await makeWorker().tick();
    expect(digests()).toHaveLength(0);
    at('2026-12-16T08:00');
    await makeWorker().tick();
    expect(digests()).toHaveLength(1);
  });

  it('retries on the next tick when sending failed', async () => {
    at('2026-12-16T07:00');
    notifier.failTimes = 1;
    await makeWorker().tick();
    expect(digests()).toHaveLength(0);
    await makeWorker().tick();
    expect(digests()).toHaveLength(1);
  });

  it('is not sent to users without a linked chat', async () => {
    const lonely = new FakeNotifier(() => []);
    at('2026-12-16T07:00');
    await makeWorker(lonely).tick();
    expect(lonely.sent).toHaveLength(0);
  });
});

describe('weekly review', () => {
  it('is sent Sunday evening with done vs open and long-overdue tasks', async () => {
    at('2026-12-14T08:00'); // Senin
    const old = await newTask('revisi proposal', '2026-12-15T09:00');
    const d1 = await newTask('a', null);
    const d2 = await newTask('b', null);
    await services.tasks.setStatus(userId, d1.id, 'done');
    await services.tasks.setStatus(userId, d2.id, 'done');
    notifier.sent = [];
    const weekly = () => notifier.sent.filter((s) => s.msg.text.includes('Rekap minggu ini'));

    at('2026-12-19T19:30'); // Sabtu
    await makeWorker().tick();
    expect(weekly()).toHaveLength(0);

    at('2026-12-20T19:00'); // Minggu
    await makeWorker().tick();
    expect(weekly()).toHaveLength(1);
    const m = weekly()[0]!.msg;
    expect(m.image).toBe('done');
    expect(m.text).toContain('Selesai: <b>2</b>');
    expect(m.text).toContain('Lewat tenggat: <b>1</b>');
    expect(m.text).toContain('diingatkan 3×');
    expect(m.text).toContain(`#${old.id}`);

    at('2026-12-20T21:00');
    await makeWorker().tick();
    expect(weekly()).toHaveLength(1);
  });
});
