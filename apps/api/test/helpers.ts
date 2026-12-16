import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { buildApp, createServices } from '../src/app.js';
import { loadConfig, type Config } from '../src/config.js';
import { createDb, type Db } from '../src/db/client.js';
import { TEST_DATABASE_URL } from './env.js';

export const TEST_PASSWORD = 'rahasia-banget-123';

export function testConfig(overrides: Partial<Record<string, string>> = {}): Config {
  return loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: TEST_DATABASE_URL,
    SESSION_SECRET: 'test-secret-test-secret-test-secret-123',
    LOG_LEVEL: 'silent',
    LOGIN_RATE_LIMIT_PER_MIN: '1000',
    ...overrides,
  });
}

const TABLES = ['pairing_codes', 'task_events', 'reminders', 'tasks', 'projects', 'channel_identities', 'sessions', 'settings', 'users'];

export async function resetDb(db: Db) {
  await db.execute(sql`SET FOREIGN_KEY_CHECKS = 0`);
  for (const t of TABLES) await db.execute(sql.raw(`TRUNCATE TABLE \`${t}\``));
  await db.execute(sql`SET FOREIGN_KEY_CHECKS = 1`);
}

export interface TestContext {
  app: FastifyInstance;
  db: Db;
  close(): Promise<void>;
}

export async function createTestApp(configOverrides: Partial<Record<string, string>> = {}): Promise<TestContext> {
  const config = testConfig(configOverrides);
  const { db, pool } = createDb(config.DATABASE_URL);
  const app = await buildApp({ config, db, services: createServices(db, config), logger: false });
  await app.ready();
  return {
    app,
    db,
    async close() {
      await app.close();
      await pool.end();
    },
  };
}

let userSeq = 0;

/** Creates a user, logs in, and returns the session cookie header. */
export async function loginAs(app: FastifyInstance, name = 'Hakkam', timezone?: string) {
  const email = `user${++userSeq}-${Date.now()}@example.com`;
  const user = await app.services.auth.createUser({ name, email, password: TEST_PASSWORD, timezone });
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password: TEST_PASSWORD } });
  if (res.statusCode !== 200) throw new Error(`login failed: ${res.statusCode} ${res.body}`);
  const setCookie = res.headers['set-cookie'];
  const raw = Array.isArray(setCookie) ? setCookie[0]! : setCookie!;
  return { user, email, cookie: raw.split(';')[0]! };
}

/** Small wrapper so tests read like API calls. */
export function client(app: FastifyInstance, cookie?: string) {
  const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE') => (url: string, payload?: unknown) =>
    app.inject({
      method,
      url: `/api/v1${url}`,
      ...(payload !== undefined ? { payload: payload as object } : {}),
      headers: cookie ? { cookie } : {},
    });
  return { get: call('GET'), post: call('POST'), patch: call('PATCH'), del: call('DELETE') };
}

export const hoursFromNow = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
