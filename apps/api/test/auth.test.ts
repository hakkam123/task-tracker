import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { client, createTestApp, loginAs, resetDb, TEST_PASSWORD, type TestContext } from './helpers.js';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => ctx.close());
beforeEach(async () => resetDb(ctx.db));

describe('GET /healthz', () => {
  it('reports ok when the database answers', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });
});

describe('auth', () => {
  it('rejects protected routes without a session', async () => {
    const api = client(ctx.app);
    for (const url of ['/tasks', '/projects', '/dashboard/summary', '/settings', '/auth/me']) {
      const res = await api.get(url);
      expect(res.statusCode, url).toBe(401);
    }
  });

  it('logs in, returns the user, and sets an httpOnly signed cookie', async () => {
    const { email } = await loginAs(ctx.app, 'Hakkam');
    const res = await client(ctx.app).post('/auth/login', { email, password: TEST_PASSWORD });
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ name: 'Hakkam', email, timezone: 'Asia/Jakarta' });
    expect(res.json().user.passwordHash).toBeUndefined();
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/tt_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it('accepts the email case-insensitively', async () => {
    const { email } = await loginAs(ctx.app);
    const res = await client(ctx.app).post('/auth/login', { email: email.toUpperCase(), password: TEST_PASSWORD });
    expect(res.statusCode).toBe(200);
  });

  it('rejects a wrong password and an unknown email with the same error', async () => {
    const { email } = await loginAs(ctx.app);
    const wrong = await client(ctx.app).post('/auth/login', { email, password: 'salah' });
    const unknown = await client(ctx.app).post('/auth/login', { email: 'nobody@example.com', password: 'salah' });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json().error).toBe(unknown.json().error);
  });

  it('validates the login body', async () => {
    const res = await client(ctx.app).post('/auth/login', { email: 'bukan-email' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('validation_error');
  });

  it('GET /auth/me returns the logged-in user', async () => {
    const { cookie } = await loginAs(ctx.app, 'Budi');
    const res = await client(ctx.app, cookie).get('/auth/me');
    expect(res.statusCode).toBe(200);
    expect(res.json().user.name).toBe('Budi');
  });

  it('logout destroys the session', async () => {
    const { cookie } = await loginAs(ctx.app);
    const api = client(ctx.app, cookie);
    expect((await api.post('/auth/logout')).statusCode).toBe(200);
    expect((await api.get('/auth/me')).statusCode).toBe(401);
  });

  it('ignores a tampered cookie', async () => {
    const { cookie } = await loginAs(ctx.app);
    const tampered = cookie.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
    expect((await client(ctx.app, tampered).get('/auth/me')).statusCode).toBe(401);
  });

  it('refuses to create a duplicate user', async () => {
    const { email } = await loginAs(ctx.app);
    await expect(
      ctx.app.services.auth.createUser({ name: 'X', email, password: TEST_PASSWORD }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('login rate limit', () => {
  it('returns 429 after too many attempts', async () => {
    const limited = await createTestApp({ LOGIN_RATE_LIMIT_PER_MIN: '3' });
    try {
      const api = client(limited.app);
      const codes: number[] = [];
      for (let i = 0; i < 5; i++) {
        codes.push((await api.post('/auth/login', { email: 'x@example.com', password: 'salah' })).statusCode);
      }
      expect(codes.slice(0, 3)).toEqual([401, 401, 401]);
      expect(codes[3]).toBe(429);
    } finally {
      await limited.close();
    }
  });
});
