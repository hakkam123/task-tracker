import { DateTime } from 'luxon';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { client, createTestApp, hoursFromNow, loginAs, resetDb, type TestContext } from './helpers.js';

let ctx: TestContext;
let api: ReturnType<typeof client>;

beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => ctx.close());
beforeEach(async () => {
  await resetDb(ctx.db);
  api = client(ctx.app, (await loginAs(ctx.app)).cookie);
});

describe('GET /dashboard/summary', () => {
  it('returns zeros for a new user', async () => {
    const res = await api.get('/dashboard/summary');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      timezone: 'Asia/Jakarta',
      counts: { pending: 0, dueToday: 0, overdue: 0, inbox: 0, doneThisWeek: 0 },
      upcoming: [],
    });
    expect(res.json().today).toBe(DateTime.now().setZone('Asia/Jakarta').toISODate());
  });

  it('counts pending, due today, overdue, inbox and done this week', async () => {
    const endOfToday = DateTime.now().setZone('Asia/Jakarta').endOf('day');
    const laterToday = DateTime.max(DateTime.now().plus({ minutes: 1 }), endOfToday.minus({ minutes: 1 }));
    const { id: kerja } = (await api.post('/projects', { name: 'Kerja' })).json();

    await api.post('/tasks', { title: 'today', projectId: kerja, dueAt: laterToday.toUTC().toISO() });
    await api.post('/tasks', { title: 'overdue', dueAt: hoursFromNow(-30) }); // inbox
    await api.post('/tasks', { title: 'tomorrow', projectId: kerja, dueAt: endOfToday.plus({ hours: 5 }).toUTC().toISO() });
    await api.post('/tasks', { title: 'inbox no due' });
    const { id: doneId } = (await api.post('/tasks', { title: 'finished' })).json();
    await api.post(`/tasks/${doneId}/status`, { status: 'done' });
    await api.post('/tasks', { title: 'cancelled', status: 'cancelled' });

    const s = (await api.get('/dashboard/summary')).json();
    expect(s.counts).toEqual({ pending: 4, dueToday: 1, overdue: 1, inbox: 2, doneThisWeek: 1 });
    expect(s.upcoming.map((t: { title: string }) => t.title)).toEqual(['today', 'tomorrow']);
  });

  it('limits upcoming to 5', async () => {
    for (let i = 1; i <= 7; i++) await api.post('/tasks', { title: `t${i}`, dueAt: hoursFromNow(i) });
    const s = (await api.get('/dashboard/summary')).json();
    expect(s.upcoming.map((t: { title: string }) => t.title)).toEqual(['t1', 't2', 't3', 't4', 't5']);
  });
});

describe('settings', () => {
  it('returns defaults for a new user', async () => {
    const res = await api.get('/settings');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      timezone: 'Asia/Jakarta',
      dailyDigestTime: '07:00',
      defaultReminderOffsets: [
        { type: 'day_before_at', time: '09:00' },
        { type: 'before', minutes: 60 },
      ],
      quietHours: null,
      autoCreateProjects: true,
    });
  });

  it('updates settings, including the timezone on the user', async () => {
    const res = await api.patch('/settings', {
      timezone: 'Asia/Makassar',
      dailyDigestTime: '06:30',
      defaultReminderOffsets: [{ type: 'before', minutes: 30 }],
      quietHours: { start: '22:00', end: '06:00' },
      autoCreateProjects: false,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      timezone: 'Asia/Makassar',
      dailyDigestTime: '06:30',
      quietHours: { start: '22:00', end: '06:00' },
      autoCreateProjects: false,
    });
    expect((await api.get('/auth/me')).json().user.timezone).toBe('Asia/Makassar');
    expect((await api.get('/dashboard/summary')).json().timezone).toBe('Asia/Makassar');

    expect((await api.patch('/settings', { quietHours: null })).json().quietHours).toBeNull();
  });

  it('rejects invalid values', async () => {
    expect((await api.patch('/settings', { timezone: 'Mars/Base' })).statusCode).toBe(400);
    expect((await api.patch('/settings', { dailyDigestTime: '25:00' })).statusCode).toBe(400);
    expect((await api.patch('/settings', { defaultReminderOffsets: [{ type: 'before', minutes: 0 }] })).statusCode).toBe(400);
    expect((await api.patch('/settings', {})).statusCode).toBe(400);
  });
});
