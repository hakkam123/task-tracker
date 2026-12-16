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

const eventsOf = async (id: number) => (await api.get(`/tasks/${id}/events`)).json().items as {
  type: string;
  payload: Record<string, unknown>;
}[];

describe('POST /tasks', () => {
  it('creates an Inbox task with defaults and a "created" event', async () => {
    const res = await api.post('/tasks', { title: '  kirim laporan jurnal  ' });
    expect(res.statusCode).toBe(201);
    const task = res.json();
    expect(task).toMatchObject({
      title: 'kirim laporan jurnal',
      projectId: null,
      priority: 'normal',
      status: 'todo',
      dueAt: null,
      source: 'web',
      completedAt: null,
    });
    const events = await eventsOf(task.id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'created', payload: { source: 'web', title: 'kirim laporan jurnal' } });
  });

  it('stores due dates as UTC and round-trips them exactly', async () => {
    const res = await api.post('/tasks', { title: 'x', dueAt: '2026-12-17T15:00:00+07:00' });
    expect(res.json().dueAt).toBe('2026-12-17T08:00:00.000Z');
    expect((await api.get(`/tasks/${res.json().id}`)).json().dueAt).toBe('2026-12-17T08:00:00.000Z');
  });

  it('validates input', async () => {
    expect((await api.post('/tasks', {})).statusCode).toBe(400);
    expect((await api.post('/tasks', { title: '' })).statusCode).toBe(400);
    expect((await api.post('/tasks', { title: 'x', priority: 'urgent' })).statusCode).toBe(400);
    expect((await api.post('/tasks', { title: 'x', dueAt: 'besok' })).statusCode).toBe(400);
    const bad = await api.post('/tasks', { title: 'x', status: 'nope' });
    expect(bad.json().details[0].path).toBe('status');
  });

  it("rejects a project that belongs to someone else", async () => {
    const other = client(ctx.app, (await loginAs(ctx.app, 'Lain')).cookie);
    const { id } = (await other.post('/projects', { name: 'Punya orang' })).json();
    expect((await api.post('/tasks', { title: 'x', projectId: id })).statusCode).toBe(400);
  });

  it('sets completedAt when created as done', async () => {
    const task = (await api.post('/tasks', { title: 'x', status: 'done' })).json();
    expect(task.completedAt).not.toBeNull();
  });
});

describe('GET /tasks', () => {
  beforeEach(async () => {
    const { id: kerja } = (await api.post('/projects', { name: 'Kerja' })).json();
    await api.post('/tasks', { title: 'laporan jurnal', projectId: kerja, priority: 'high', dueAt: hoursFromNow(2) });
    await api.post('/tasks', { title: 'beli galon', dueAt: hoursFromNow(-3) });
    await api.post('/tasks', { title: 'rapat 100% penting', projectId: kerja, status: 'doing', dueAt: hoursFromNow(30) });
    await api.post('/tasks', { title: 'lama', status: 'done', dueAt: hoursFromNow(-48) });
    await api.post('/tasks', { title: 'ide random', priority: 'low' });
  });

  const titles = async (qs: string) => {
    const res = await api.get(`/tasks${qs}`);
    expect(res.statusCode, qs).toBe(200);
    return res.json().items.map((t: { title: string }) => t.title);
  };

  it('lists all tasks sorted by due (nulls last) with a total', async () => {
    const res = (await api.get('/tasks')).json();
    expect(res.total).toBe(5);
    expect(res.items.map((t: { title: string }) => t.title)).toEqual([
      'lama',
      'beli galon',
      'laporan jurnal',
      'rapat 100% penting',
      'ide random',
    ]);
  });

  it('filters by status list, priority and project', async () => {
    expect(await titles('?status=todo,doing')).toHaveLength(4);
    expect(await titles('?status=done')).toEqual(['lama']);
    expect(await titles('?priority=high,low')).toEqual(['laporan jurnal', 'ide random']);
    expect(await titles('?project=inbox&status=todo')).toEqual(['beli galon', 'ide random']);
    const kerjaId = (await api.get('/projects')).json().items[0].id;
    expect(await titles(`?project=${kerjaId}`)).toEqual(['laporan jurnal', 'rapat 100% penting']);
  });

  it('filters overdue (open tasks past due only)', async () => {
    expect(await titles('?overdue=true')).toEqual(['beli galon']);
  });

  it('filters by due range', async () => {
    expect(await titles(`?dueFrom=${encodeURIComponent(hoursFromNow(0))}&dueTo=${encodeURIComponent(hoursFromNow(24))}`)).toEqual([
      'laporan jurnal',
    ]);
  });

  it('searches title text, treating % literally', async () => {
    expect(await titles('?q=jurnal')).toEqual(['laporan jurnal']);
    expect(await titles('?q=100%25')).toEqual(['rapat 100% penting']);
    expect(await titles('?q=%25')).toEqual(['rapat 100% penting']);
  });

  it('sorts by priority', async () => {
    expect((await titles('?sort=priority'))[0]).toBe('laporan jurnal');
  });

  it('paginates', async () => {
    const page = (await api.get('/tasks?limit=2&offset=2')).json();
    expect(page.total).toBe(5);
    expect(page.items.map((t: { title: string }) => t.title)).toEqual(['laporan jurnal', 'rapat 100% penting']);
  });

  it('rejects bad filters', async () => {
    expect((await api.get('/tasks?status=bogus')).statusCode).toBe(400);
    expect((await api.get('/tasks?limit=0')).statusCode).toBe(400);
  });
});

describe('PATCH /tasks/:id', () => {
  it('edits fields and records exactly what changed', async () => {
    const { id } = (await api.post('/tasks', { title: 'lama', priority: 'normal' })).json();
    const res = await api.patch(`/tasks/${id}`, { title: 'baru', priority: 'normal', notes: 'catatan' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ title: 'baru', notes: 'catatan' });
    const edited = (await eventsOf(id)).filter((e) => e.type === 'edited');
    expect(edited).toHaveLength(1);
    expect(edited[0]!.payload.changes).toEqual({
      title: { from: 'lama', to: 'baru' },
      notes: { from: null, to: 'catatan' },
    });
  });

  it('writes no event when nothing actually changes', async () => {
    const { id } = (await api.post('/tasks', { title: 'sama', dueAt: '2026-12-20T02:00:00Z' })).json();
    await api.patch(`/tasks/${id}`, { title: 'sama', dueAt: '2026-12-20T09:00:00+07:00' });
    expect((await eventsOf(id)).map((e) => e.type)).toEqual(['created']);
  });

  it('can move a task into a project and back to the Inbox', async () => {
    const { id: projectId } = (await api.post('/projects', { name: 'Kerja' })).json();
    const { id } = (await api.post('/tasks', { title: 'x' })).json();
    expect((await api.patch(`/tasks/${id}`, { projectId })).json().projectId).toBe(projectId);
    expect((await api.patch(`/tasks/${id}`, { projectId: null })).json().projectId).toBeNull();
  });

  it('status inside a patch logs a status event too', async () => {
    const { id } = (await api.post('/tasks', { title: 'x' })).json();
    await api.patch(`/tasks/${id}`, { title: 'y', status: 'waiting' });
    expect((await eventsOf(id)).map((e) => e.type)).toEqual(['created', 'edited', 'status_changed']);
  });

  it('404s for a missing task and 400s for an empty patch', async () => {
    expect((await api.patch('/tasks/999999', { title: 'x' })).statusCode).toBe(404);
    const { id } = (await api.post('/tasks', { title: 'x' })).json();
    expect((await api.patch(`/tasks/${id}`, {})).statusCode).toBe(400);
  });
});

describe('POST /tasks/:id/status', () => {
  it('done sets completedAt and logs "done"; reopening clears it', async () => {
    const { id } = (await api.post('/tasks', { title: 'x' })).json();
    const done = (await api.post(`/tasks/${id}/status`, { status: 'done' })).json();
    expect(done.status).toBe('done');
    expect(done.completedAt).not.toBeNull();

    const reopened = (await api.post(`/tasks/${id}/status`, { status: 'doing' })).json();
    expect(reopened.completedAt).toBeNull();

    const events = await eventsOf(id);
    expect(events.map((e) => e.type)).toEqual(['created', 'done', 'status_changed']);
    expect(events[2]!.payload).toMatchObject({ from: 'done', to: 'doing', source: 'web' });
  });

  it('is idempotent when the status does not change', async () => {
    const { id } = (await api.post('/tasks', { title: 'x' })).json();
    await api.post(`/tasks/${id}/status`, { status: 'todo' });
    expect(await eventsOf(id)).toHaveLength(1);
  });

  it('rejects an unknown status', async () => {
    const { id } = (await api.post('/tasks', { title: 'x' })).json();
    expect((await api.post(`/tasks/${id}/status`, { status: 'selesai' })).statusCode).toBe(400);
  });
});

describe('POST /tasks/:id/snooze', () => {
  it('pushes the due time by a duration from now', async () => {
    const { id } = (await api.post('/tasks', { title: 'x', dueAt: hoursFromNow(-1) })).json();
    const before = Date.now();
    const res = await api.post(`/tasks/${id}/snooze`, { duration: '2h' });
    expect(res.statusCode).toBe(200);
    const due = new Date(res.json().dueAt).getTime();
    expect(due).toBeGreaterThanOrEqual(before + 2 * 3_600_000 - 1000);
    expect(due).toBeLessThanOrEqual(Date.now() + 2 * 3_600_000 + 1000);
    const snoozed = (await eventsOf(id)).find((e) => e.type === 'snoozed')!;
    expect(snoozed.payload).toMatchObject({ source: 'web', to: res.json().dueAt });
  });

  it('accepts an absolute time', async () => {
    const { id } = (await api.post('/tasks', { title: 'x' })).json();
    const until = '2099-01-01T01:00:00.000Z';
    expect((await api.post(`/tasks/${id}/snooze`, { until })).json().dueAt).toBe(until);
  });

  it('rejects past times, bad durations and finished tasks', async () => {
    const { id } = (await api.post('/tasks', { title: 'x' })).json();
    expect((await api.post(`/tasks/${id}/snooze`, { until: '2000-01-01T00:00:00Z' })).statusCode).toBe(400);
    expect((await api.post(`/tasks/${id}/snooze`, { duration: 'besok' })).statusCode).toBe(400);
    await api.post(`/tasks/${id}/status`, { status: 'done' });
    expect((await api.post(`/tasks/${id}/snooze`, { duration: '1h' })).statusCode).toBe(400);
  });
});

describe('DELETE /tasks/:id', () => {
  it('deletes the task and its events', async () => {
    const { id } = (await api.post('/tasks', { title: 'x' })).json();
    expect((await api.del(`/tasks/${id}`)).statusCode).toBe(204);
    expect((await api.get(`/tasks/${id}`)).statusCode).toBe(404);
    expect((await api.get(`/tasks/${id}/events`)).statusCode).toBe(404);
  });
});

describe('isolation between users', () => {
  it("cannot read, change or delete someone else's task", async () => {
    const { id } = (await api.post('/tasks', { title: 'punyaku' })).json();
    const other = client(ctx.app, (await loginAs(ctx.app, 'Lain')).cookie);
    expect((await other.get('/tasks')).json().total).toBe(0);
    expect((await other.get(`/tasks/${id}`)).statusCode).toBe(404);
    expect((await other.patch(`/tasks/${id}`, { title: 'hack' })).statusCode).toBe(404);
    expect((await other.post(`/tasks/${id}/status`, { status: 'done' })).statusCode).toBe(404);
    expect((await other.post(`/tasks/${id}/snooze`, { duration: '1h' })).statusCode).toBe(404);
    expect((await other.get(`/tasks/${id}/events`)).statusCode).toBe(404);
    expect((await other.del(`/tasks/${id}`)).statusCode).toBe(404);
    expect((await api.get(`/tasks/${id}`)).json().title).toBe('punyaku');
  });
});
