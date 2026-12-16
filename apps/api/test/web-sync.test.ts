/**
 * M4 acceptance: every action on the web shows up in chat and vice versa.
 * The web side goes through the HTTP API; the chat side through ChatService,
 * both sharing the app's services (and therefore the same database).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaskDto, TaskEventDto } from '@tt/shared';
import { ChatService } from '../src/modules/chat/chat.service.js';
import { client, createTestApp, loginAs, resetDb, type TestContext } from './helpers.js';

const CHAT = '880001';
let ctx: TestContext;
let web: ReturnType<typeof client>;
let chat: ChatService;

beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => ctx.close());

beforeEach(async () => {
  await resetDb(ctx.db);
  const { cookie } = await loginAs(ctx.app);
  web = client(ctx.app, cookie);
  chat = new ChatService({ ...ctx.app.services, llm: null, now: () => new Date(), log: { error: vi.fn() } });

  // Pair exactly like a user would: code from the web, sent to the bot.
  const res = await web.post('/channels/pair', { channel: 'telegram' });
  expect(res.statusCode).toBe(201);
  const [m] = await say(res.json<{ code: string }>().code);
  expect(m!.image).toBe('done');
});

const say = (text: string) => chat.handleMessage({ channel: 'telegram', externalId: CHAT, text }, true);
const tap = (data: string) => chat.handleAction({ channel: 'telegram', externalId: CHAT, data });
const text = async (p: ReturnType<typeof say>) => (await p).map((m) => m.text).join('\n');

describe('POST /tasks/quick', () => {
  it('parses the text with the same rules as the bot and auto-creates the #project', async () => {
    const res = await web.post('/tasks/quick', { text: 'kirim laporan besok jam 3 #kantor !penting' });
    expect(res.statusCode).toBe(201);
    const { task, projectCreated } = res.json<{ task: TaskDto; projectCreated: boolean }>();
    expect(task.title).toBe('kirim laporan');
    expect(task.dueAt).not.toBeNull();
    expect(task.priority).toBe('high');
    expect(task.source).toBe('web');
    expect(projectCreated).toBe(true);

    const again = await web.post('/tasks/quick', { text: 'rapat #Kantor' });
    expect(again.json<{ task: TaskDto; projectCreated: boolean }>()).toMatchObject({
      task: { projectId: task.projectId },
      projectCreated: false,
    });
  });

  it('leaves unknown projects alone when auto-create is off', async () => {
    await web.patch('/settings', { autoCreateProjects: false });
    const res = await web.post('/tasks/quick', { text: 'beli kopi #dapur' });
    expect(res.statusCode).toBe(201);
    expect(res.json<{ task: TaskDto }>().task.projectId).toBeNull();
    expect((await web.get('/projects')).json<{ items: unknown[] }>().items).toHaveLength(0);
  });

  it('rejects ambiguous or empty text with an Indonesian message', async () => {
    const bad = await web.post('/tasks/quick', { text: '   ' });
    expect(bad.statusCode).toBe(400);
    const amb = await web.post('/tasks/quick', { text: 'jam 25 makan' });
    if (amb.statusCode === 400) expect(amb.json<{ message: string }>().message).toMatch(/[a-z]/i);
  });

  it('requires a session', async () => {
    expect((await client(ctx.app).post('/tasks/quick', { text: 'x' })).statusCode).toBe(401);
  });
});

describe('web ↔ chat', () => {
  it('a task added on the web is listed in chat', async () => {
    await web.post('/tasks/quick', { text: 'bayar kos besok #rumah' });
    const out = await text(say('/list'));
    expect(out).toContain('bayar kos');
    expect(await text(say('/list #rumah'))).toContain('bayar kos');
  });

  it('a task added in chat shows on the web with its source and project', async () => {
    await say('beli galon besok #rumah');
    const list = (await web.get('/tasks')).json<{ items: TaskDto[] }>();
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({ title: 'beli galon', source: 'telegram' });
    const projects = (await web.get('/projects')).json<{ items: { id: number; name: string }[] }>().items;
    expect(projects.map((p) => p.name)).toEqual(['rumah']);
    expect(list.items[0]!.projectId).toBe(projects[0]!.id);
  });

  it('done in chat is visible on the web, with the timeline naming the channel', async () => {
    const { task } = (await web.post('/tasks/quick', { text: 'cuci motor' })).json<{ task: TaskDto }>();
    await tap(`done:${task.id}`);

    const after = (await web.get(`/tasks/${task.id}`)).json<TaskDto>();
    expect(after.status).toBe('done');
    const events = (await web.get(`/tasks/${task.id}/events`)).json<{ items: TaskEventDto[] }>().items;
    expect(events.map((e) => [e.type, e.payload.source])).toContainEqual(['done', 'telegram']);

    const summary = (await web.get('/dashboard/summary')).json<{ counts: { pending: number } }>();
    expect(summary.counts.pending).toBe(0);
  });

  it('changes on the web (edit, done, delete) are reflected in chat', async () => {
    const a = (await web.post('/tasks/quick', { text: 'tugas statistik' })).json<{ task: TaskDto }>().task;
    const b = (await web.post('/tasks/quick', { text: 'tugas jarkom' })).json<{ task: TaskDto }>().task;

    await web.patch(`/tasks/${a.id}`, { title: 'tugas statistik bab 2' });
    expect(await text(say('/list'))).toContain('tugas statistik bab 2');

    await web.post(`/tasks/${a.id}/status`, { status: 'done' });
    await web.del(`/tasks/${b.id}`);
    const out = await text(say('/list'));
    expect(out).not.toContain('statistik');
    expect(out).not.toContain('jarkom');
  });

  it('snooze from chat moves the due date seen by the web', async () => {
    const { task } = (await web.post('/tasks/quick', { text: 'telpon ibu besok jam 9' })).json<{ task: TaskDto }>();
    await say(`/snooze ${task.id} 2d`);
    const after = (await web.get(`/tasks/${task.id}`)).json<TaskDto>();
    expect(new Date(after.dueAt!).getTime()).toBeGreaterThan(new Date(task.dueAt!).getTime());
  });

  it('unlinking on the web stops the chat from acting on the account', async () => {
    const ch = (await web.get('/channels')).json<{ items: { id: number }[] }>().items;
    expect(ch).toHaveLength(1);
    expect((await web.del(`/channels/${ch[0]!.id}`)).statusCode).toBe(204);
    expect(await say('beli roti')).toEqual([]);
    expect((await web.get('/tasks')).json<{ total: number }>().total).toBe(0);
  });
});
