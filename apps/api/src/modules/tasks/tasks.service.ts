import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, like, lt, sql, type SQL } from 'drizzle-orm';
import {
  OPEN_STATUSES,
  type CreateTaskInput,
  type ListTasksQuery,
  type Paginated,
  type SnoozeInput,
  type TaskDto,
  type TaskEventDto,
  type TaskSource,
  type TaskStatus,
  type UpdateTaskInput,
} from '@tt/shared';
import type { Db } from '../../db/client.js';
import { projects, taskEvents, tasks, type TaskEventRow, type TaskRow } from '../../db/schema.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { durationToMs, toIso } from '../../lib/time.js';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type Executor = Db | Tx;

export const toTaskDto = (t: TaskRow): TaskDto => ({
  id: t.id,
  projectId: t.projectId,
  title: t.title,
  notes: t.notes,
  priority: t.priority,
  status: t.status,
  dueAt: toIso(t.dueAt),
  source: t.source,
  createdAt: t.createdAt.toISOString(),
  updatedAt: t.updatedAt.toISOString(),
  completedAt: toIso(t.completedAt),
});

const toEventDto = (e: TaskEventRow): TaskEventDto => ({
  id: e.id,
  taskId: e.taskId,
  type: e.type,
  payload: e.payload,
  createdAt: e.createdAt.toISOString(),
});

const EDITABLE_FIELDS = ['title', 'notes', 'projectId', 'priority', 'dueAt'] as const;

/** Hook for things that react to task changes (e.g. reminder scheduling in M3). */
export interface TaskChangeListener {
  onTaskChanged(task: TaskRow, executor: Executor): Promise<void>;
  onTaskDeleted?(taskId: number): Promise<void>;
}

/**
 * The only place task state changes. Web routes and chat adapters both call
 * this, and every change writes a task_events row in the same transaction.
 */
export class TasksService {
  private listeners: TaskChangeListener[] = [];

  constructor(
    private readonly db: Db,
    private readonly now: () => Date = () => new Date(),
  ) {}

  addListener(l: TaskChangeListener) {
    this.listeners.push(l);
  }

  private async notify(task: TaskRow, tx: Executor) {
    for (const l of this.listeners) await l.onTaskChanged(task, tx);
  }

  private async assertProject(userId: number, projectId: number | null | undefined, ex: Executor) {
    if (projectId == null) return;
    const p = await ex.query.projects.findFirst({
      where: and(eq(projects.id, projectId), eq(projects.userId, userId)),
    });
    if (!p) throw badRequest('Project tidak ditemukan');
  }

  private async getRow(userId: number, id: number, ex: Executor = this.db): Promise<TaskRow> {
    const row = await ex.query.tasks.findFirst({ where: and(eq(tasks.id, id), eq(tasks.userId, userId)) });
    if (!row) throw notFound(`Task #${id}`);
    return row;
  }

  private async reload(id: number, ex: Executor): Promise<TaskRow> {
    return (await ex.query.tasks.findFirst({ where: eq(tasks.id, id) }))!;
  }

  private async logEvent(ex: Executor, taskId: number, type: TaskEventRow['type'], payload: Record<string, unknown>) {
    await ex.insert(taskEvents).values({ taskId, type, payload, createdAt: this.now() });
  }

  async get(userId: number, id: number): Promise<TaskDto> {
    return toTaskDto(await this.getRow(userId, id));
  }

  async list(userId: number, q: Partial<ListTasksQuery> = {}): Promise<Paginated<TaskDto>> {
    const where: (SQL | undefined)[] = [eq(tasks.userId, userId)];
    if (q.status?.length) where.push(inArray(tasks.status, q.status));
    if (q.priority?.length) where.push(inArray(tasks.priority, q.priority));
    if (q.project === 'inbox') where.push(isNull(tasks.projectId));
    else if (typeof q.project === 'number') where.push(eq(tasks.projectId, q.project));
    if (q.dueFrom) where.push(gte(tasks.dueAt, new Date(q.dueFrom)));
    if (q.dueTo) where.push(lt(tasks.dueAt, new Date(q.dueTo)));
    if (q.overdue === true) {
      where.push(isNotNull(tasks.dueAt), lt(tasks.dueAt, this.now()), inArray(tasks.status, [...OPEN_STATUSES]));
    }
    if (q.q) {
      const pattern = `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      where.push(sql`(${like(tasks.title, pattern)} or ${like(tasks.notes, pattern)})`);
    }
    const cond = and(...where);

    const order = {
      due: [sql`${tasks.dueAt} is null`, asc(tasks.dueAt), desc(tasks.id)],
      created: [desc(tasks.createdAt), desc(tasks.id)],
      updated: [desc(tasks.updatedAt), desc(tasks.id)],
      priority: [sql`field(${tasks.priority}, 'high', 'normal', 'low')`, sql`${tasks.dueAt} is null`, asc(tasks.dueAt)],
    }[q.sort ?? 'due'];

    const [rows, [count]] = await Promise.all([
      this.db
        .select()
        .from(tasks)
        .where(cond)
        .orderBy(...order)
        .limit(q.limit ?? 50)
        .offset(q.offset ?? 0),
      this.db.select({ n: sql<number>`count(*)` }).from(tasks).where(cond),
    ]);
    return { items: rows.map(toTaskDto), total: Number(count?.n ?? 0) };
  }

  async create(userId: number, input: CreateTaskInput, source: TaskSource = 'web'): Promise<TaskDto> {
    return this.db.transaction(async (tx) => {
      await this.assertProject(userId, input.projectId, tx);
      const now = this.now();
      const status = input.status ?? 'todo';
      const [res] = await tx.insert(tasks).values({
        userId,
        projectId: input.projectId ?? null,
        title: input.title.trim(),
        notes: input.notes ?? null,
        priority: input.priority ?? 'normal',
        status,
        dueAt: input.dueAt ? new Date(input.dueAt) : null,
        source,
        createdAt: now,
        updatedAt: now,
        completedAt: status === 'done' ? now : null,
      });
      const task = await this.reload(res.insertId, tx);
      await this.logEvent(tx, task.id, 'created', {
        source,
        title: task.title,
        projectId: task.projectId,
        priority: task.priority,
        dueAt: toIso(task.dueAt),
      });
      await this.notify(task, tx);
      return toTaskDto(task);
    });
  }

  async update(userId: number, id: number, input: UpdateTaskInput, source: TaskSource = 'web'): Promise<TaskDto> {
    return this.db.transaction(async (tx) => {
      const before = await this.getRow(userId, id, tx);
      if (input.projectId !== undefined) await this.assertProject(userId, input.projectId, tx);

      const changes: Record<string, { from: unknown; to: unknown }> = {};
      const patch: Partial<typeof tasks.$inferInsert> = {};
      for (const f of EDITABLE_FIELDS) {
        if (input[f] === undefined) continue;
        const next = f === 'dueAt' ? (input.dueAt ? new Date(input.dueAt) : null) : input[f];
        const prev = before[f];
        const same = prev instanceof Date || next instanceof Date
          ? toIso(prev as Date | null) === toIso(next as Date | null)
          : prev === next;
        if (same) continue;
        (patch as Record<string, unknown>)[f] = next;
        changes[f] = {
          from: prev instanceof Date ? prev.toISOString() : prev,
          to: next instanceof Date ? next.toISOString() : next,
        };
      }

      const now = this.now();
      let changed = false;
      if (Object.keys(patch).length > 0) {
        await tx.update(tasks).set({ ...patch, updatedAt: now }).where(eq(tasks.id, id));
        await this.logEvent(tx, id, 'edited', { source, changes });
        changed = true;
      }
      if (input.status !== undefined && input.status !== before.status) {
        await this.applyStatus(tx, before, input.status, source);
        changed = true;
      }
      const task = await this.reload(id, tx);
      if (changed) await this.notify(task, tx);
      return toTaskDto(task);
    });
  }

  private async applyStatus(tx: Executor, before: TaskRow, status: TaskStatus, source: TaskSource) {
    const now = this.now();
    await tx
      .update(tasks)
      .set({ status, updatedAt: now, completedAt: status === 'done' ? now : null })
      .where(eq(tasks.id, before.id));
    if (status === 'done') await this.logEvent(tx, before.id, 'done', { source, from: before.status });
    else await this.logEvent(tx, before.id, 'status_changed', { source, from: before.status, to: status });
  }

  async setStatus(userId: number, id: number, status: TaskStatus, source: TaskSource = 'web'): Promise<TaskDto> {
    return this.db.transaction(async (tx) => {
      const before = await this.getRow(userId, id, tx);
      if (before.status === status) return toTaskDto(before);
      await this.applyStatus(tx, before, status, source);
      const task = await this.reload(id, tx);
      await this.notify(task, tx);
      return toTaskDto(task);
    });
  }

  /** Pushes the due time to `until`, or to now + duration. */
  async snooze(userId: number, id: number, input: SnoozeInput, source: TaskSource = 'web'): Promise<TaskDto> {
    return this.db.transaction(async (tx) => {
      const before = await this.getRow(userId, id, tx);
      if (before.status === 'done' || before.status === 'cancelled') {
        throw badRequest('Task yang sudah selesai/dibatalkan tidak bisa di-snooze');
      }
      const now = this.now();
      const to = 'until' in input ? new Date(input.until) : new Date(now.getTime() + durationToMs(input.duration));
      if (to.getTime() <= now.getTime()) throw badRequest('Waktu snooze harus di masa depan');
      await tx.update(tasks).set({ dueAt: to, updatedAt: now }).where(eq(tasks.id, id));
      await this.logEvent(tx, id, 'snoozed', { source, from: toIso(before.dueAt), to: to.toISOString() });
      const task = await this.reload(id, tx);
      await this.notify(task, tx);
      return toTaskDto(task);
    });
  }

  async remove(userId: number, id: number): Promise<void> {
    await this.getRow(userId, id);
    await this.db.delete(tasks).where(eq(tasks.id, id));
    for (const l of this.listeners) await l.onTaskDeleted?.(id);
  }

  async events(userId: number, id: number): Promise<TaskEventDto[]> {
    await this.getRow(userId, id);
    const rows = await this.db
      .select()
      .from(taskEvents)
      .where(eq(taskEvents.taskId, id))
      .orderBy(asc(taskEvents.createdAt), asc(taskEvents.id));
    return rows.map(toEventDto);
  }

  /** Records a non-state event (e.g. "reminded") from other modules. */
  async recordEvent(taskId: number, type: TaskEventRow['type'], payload: Record<string, unknown>) {
    await this.logEvent(this.db, taskId, type, payload);
  }

  /** Used by the dashboard. */
  async upcoming(userId: number, limit: number): Promise<TaskDto[]> {
    const rows = await this.db
      .select()
      .from(tasks)
      .where(
        and(
          eq(tasks.userId, userId),
          inArray(tasks.status, [...OPEN_STATUSES]),
          gte(tasks.dueAt, this.now()),
        ),
      )
      .orderBy(asc(tasks.dueAt))
      .limit(limit);
    return rows.map(toTaskDto);
  }

  async counts(userId: number, bounds: { dayStart: Date; dayEnd: Date; weekStart: Date }) {
    const now = this.now();
    const open = sql`${tasks.status} in ('todo','doing','waiting')`;
    const [row] = await this.db
      .select({
        pending: sql<number>`count(case when ${open} then 1 end)`,
        dueToday: sql<number>`count(case when ${open} and ${tasks.dueAt} >= ${bounds.dayStart} and ${tasks.dueAt} < ${bounds.dayEnd} then 1 end)`,
        overdue: sql<number>`count(case when ${open} and ${tasks.dueAt} < ${now} then 1 end)`,
        inbox: sql<number>`count(case when ${open} and ${tasks.projectId} is null then 1 end)`,
        doneThisWeek: sql<number>`count(case when ${tasks.status} = 'done' and ${tasks.completedAt} >= ${bounds.weekStart} then 1 end)`,
      })
      .from(tasks)
      .where(eq(tasks.userId, userId));
    return {
      pending: Number(row?.pending ?? 0),
      dueToday: Number(row?.dueToday ?? 0),
      overdue: Number(row?.overdue ?? 0),
      inbox: Number(row?.inbox ?? 0),
      doneThisWeek: Number(row?.doneThisWeek ?? 0),
    };
  }
}

