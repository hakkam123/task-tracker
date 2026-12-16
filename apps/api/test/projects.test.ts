import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { client, createTestApp, loginAs, resetDb, type TestContext } from './helpers.js';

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

describe('projects', () => {
  it('creates a project with an auto color and lists it', async () => {
    const res = await api.post('/projects', { name: 'Timedoor' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ name: 'Timedoor', archivedAt: null, taskCount: 0, doneCount: 0 });
    expect(res.json().color).toMatch(/^#[0-9a-f]{6}$/i);

    const list = await api.get('/projects');
    expect(list.json().items.map((p: { name: string }) => p.name)).toEqual(['Timedoor']);
  });

  it('accepts an explicit color and rejects a bad one', async () => {
    expect((await api.post('/projects', { name: 'Kerja', color: '#123abc' })).json().color).toBe('#123abc');
    expect((await api.post('/projects', { name: 'Bad', color: 'red' })).statusCode).toBe(400);
  });

  it('rejects duplicate names, case-insensitively', async () => {
    await api.post('/projects', { name: 'Kerja' });
    const dup = await api.post('/projects', { name: 'kerja' });
    expect(dup.statusCode).toBe(409);
  });

  it('renames, recolors, archives and unarchives', async () => {
    const { id } = (await api.post('/projects', { name: 'Kerja' })).json();
    const renamed = await api.patch(`/projects/${id}`, { name: 'Kantor', color: '#000000' });
    expect(renamed.json()).toMatchObject({ name: 'Kantor', color: '#000000' });

    const archived = await api.patch(`/projects/${id}`, { archived: true });
    expect(archived.json().archivedAt).not.toBeNull();
    expect((await api.get('/projects')).json().items).toHaveLength(0);
    expect((await api.get('/projects?includeArchived=true')).json().items).toHaveLength(1);

    const back = await api.patch(`/projects/${id}`, { archived: false });
    expect(back.json().archivedAt).toBeNull();
  });

  it('rejects an empty patch', async () => {
    const { id } = (await api.post('/projects', { name: 'Kerja' })).json();
    expect((await api.patch(`/projects/${id}`, {})).statusCode).toBe(400);
  });

  it('reports progress as done/total, ignoring cancelled tasks', async () => {
    const { id: projectId } = (await api.post('/projects', { name: 'Kerja' })).json();
    const mk = async (status: string) => api.post('/tasks', { title: `t-${status}`, projectId, status });
    await mk('todo');
    await mk('done');
    await mk('done');
    await mk('cancelled');
    const p = (await api.get(`/projects/${projectId}`)).json();
    expect(p).toMatchObject({ taskCount: 3, doneCount: 2 });
  });

  it('deleting a project moves its tasks to the Inbox', async () => {
    const { id: projectId } = (await api.post('/projects', { name: 'Kerja' })).json();
    const { id: taskId } = (await api.post('/tasks', { title: 'a', projectId })).json();
    expect((await api.del(`/projects/${projectId}`)).statusCode).toBe(204);
    expect((await api.get(`/projects/${projectId}`)).statusCode).toBe(404);
    expect((await api.get(`/tasks/${taskId}`)).json().projectId).toBeNull();
  });

  it("hides other users' projects", async () => {
    const { id } = (await api.post('/projects', { name: 'Rahasia' })).json();
    const other = client(ctx.app, (await loginAs(ctx.app, 'Orang lain')).cookie);
    expect((await other.get('/projects')).json().items).toHaveLength(0);
    expect((await other.get(`/projects/${id}`)).statusCode).toBe(404);
    expect((await other.patch(`/projects/${id}`, { name: 'X' })).statusCode).toBe(404);
    expect((await other.del(`/projects/${id}`)).statusCode).toBe(404);
  });
});
