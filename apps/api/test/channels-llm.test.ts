import { DateTime } from 'luxon';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildPrompt, GroqTaskLlm, toDraft } from '../src/modules/chat/llm.js';
import { client, createTestApp, loginAs, resetDb, type TestContext } from './helpers.js';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => ctx.close());
beforeEach(async () => resetDb(ctx.db));

describe('/api/v1/channels', () => {
  it('issues a 6-digit code, lists the linked chat, and unlinks it', async () => {
    const { cookie, user } = await loginAs(ctx.app);
    const api = client(ctx.app, cookie);

    const res = await api.post('/channels/pair', { channel: 'telegram' });
    expect(res.statusCode).toBe(201);
    expect(res.json().code).toMatch(/^\d{6}$/);
    expect(new Date(res.json().expiresAt).getTime()).toBeGreaterThan(Date.now());

    expect(await ctx.app.services.pairing.verify('telegram', '42', res.json().code)).toBe(user.id);
    const list = (await api.get('/channels')).json().items;
    expect(list).toEqual([expect.objectContaining({ channel: 'telegram', externalId: '42' })]);

    expect((await api.del(`/channels/${list[0].id}`)).statusCode).toBe(204);
    expect(await ctx.app.services.pairing.userFor('telegram', '42')).toBeNull();
  });

  it('validates the channel and requires login', async () => {
    const { cookie } = await loginAs(ctx.app);
    expect((await client(ctx.app, cookie).post('/channels/pair', { channel: 'sms' })).statusCode).toBe(400);
    expect((await client(ctx.app).post('/channels/pair', { channel: 'telegram' })).statusCode).toBe(401);
  });

  it("cannot unlink someone else's chat", async () => {
    const a = await loginAs(ctx.app, 'A');
    const { code } = await ctx.app.services.pairing.createCode(a.user.id, 'telegram');
    await ctx.app.services.pairing.verify('telegram', '99', code);
    const id = (await client(ctx.app, a.cookie).get('/channels')).json().items[0].id;
    const b = await loginAs(ctx.app, 'B');
    expect((await client(ctx.app, b.cookie).del(`/channels/${id}`)).statusCode).toBe(404);
  });
});

describe('LLM output handling', () => {
  const now = DateTime.fromISO('2026-12-16T10:00', { zone: 'Asia/Jakarta' }).toJSDate();

  it('converts local due time to UTC', () => {
    const d = toDraft({ title: 'rapat', due: '2026-12-16T17:30', project: 'kerja', priority: 'high' }, now, 'Asia/Jakarta');
    expect(d).toEqual({ title: 'rapat', dueAt: new Date('2026-12-16T10:30:00Z'), project: 'kerja', priority: 'high' });
  });

  it('drops past due dates and junk fields, rejects missing titles', () => {
    expect(toDraft({ title: 'x', due: '2026-12-01T09:00', project: null, priority: null }, now, 'Asia/Jakarta')?.dueAt).toBeNull();
    expect(toDraft({ title: 'x', due: null, project: 'a b!', priority: 'urgent' }, now, 'Asia/Jakarta')).toEqual({
      title: 'x',
      dueAt: null,
      project: null,
      priority: null,
    });
    expect(toDraft({ due: null }, now, 'Asia/Jakarta')).toBeNull();
    expect(toDraft({ title: 'x', due: 'besok', project: null, priority: null }, now, 'Asia/Jakarta')).toBeNull();
  });

  it('tells the model the current local date', () => {
    expect(buildPrompt('x', now, 'Asia/Jakarta').system).toContain('Rabu, 16 Desember 2026 jam 10:00');
  });

  it('GroqTaskLlm calls the API and parses the JSON reply', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ title: 'rapat', due: '2026-12-16T17:30', project: null, priority: null }) } }],
        }),
        { status: 200 },
      ),
    );
    const llm = new GroqTaskLlm('key-123', 'test-model', { warn: vi.fn() }, fetchImpl as unknown as typeof fetch);
    const d = await llm.parse('rapat sebelum maghrib', { now, timezone: 'Asia/Jakarta' });
    expect(d?.dueAt?.toISOString()).toBe('2026-12-16T10:30:00.000Z');
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer key-123');
    expect(JSON.parse(init.body as string)).toMatchObject({ model: 'test-model', temperature: 0 });
  });

  it('GroqTaskLlm returns null on HTTP errors and bad JSON', async () => {
    const warn = vi.fn();
    const failing = new GroqTaskLlm('k', 'm', { warn }, (async () => new Response('rate limited', { status: 429 })) as unknown as typeof fetch);
    expect(await failing.parse('x', { now, timezone: 'Asia/Jakarta' })).toBeNull();
    expect(warn).toHaveBeenCalled();
    const junk = new GroqTaskLlm('k', 'm', { warn }, (async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: 'not json' } }] }))) as unknown as typeof fetch);
    expect(await junk.parse('x', { now, timezone: 'Asia/Jakarta' })).toBeNull();
  });
});
