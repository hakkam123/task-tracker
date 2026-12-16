import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { CreateProjectInput, ProjectDto, UpdateProjectInput } from '@tt/shared';
import type { Db } from '../../db/client.js';
import { projects, tasks, type ProjectRow } from '../../db/schema.js';
import { conflict, notFound } from '../../lib/errors.js';
import { toIso } from '../../lib/time.js';

/** A friendly palette for auto-assigned project colors. */
export const PROJECT_COLORS = ['#3ECF8E', '#5CB8FF', '#FFC93C', '#FF6B57', '#B69CFF', '#FF9EC7', '#FF8A3D', '#2EC4B6'];

const isDuplicate = (e: unknown) =>
  typeof e === 'object' && e !== null && 'cause' in e
    ? (e as { cause?: { code?: string } }).cause?.code === 'ER_DUP_ENTRY'
    : (e as { code?: string })?.code === 'ER_DUP_ENTRY';

const toDto = (p: ProjectRow, taskCount = 0, doneCount = 0): ProjectDto => ({
  id: p.id,
  name: p.name,
  color: p.color,
  archivedAt: toIso(p.archivedAt),
  taskCount,
  doneCount,
});

export class ProjectsService {
  constructor(private readonly db: Db) {}

  async list(userId: number, includeArchived = false): Promise<ProjectDto[]> {
    const rows = await this.db
      .select({
        project: projects,
        taskCount: sql<number>`count(case when ${tasks.status} <> 'cancelled' then 1 end)`,
        doneCount: sql<number>`count(case when ${tasks.status} = 'done' then 1 end)`,
      })
      .from(projects)
      .leftJoin(tasks, eq(tasks.projectId, projects.id))
      .where(and(eq(projects.userId, userId), includeArchived ? undefined : isNull(projects.archivedAt)))
      .groupBy(projects.id)
      .orderBy(asc(projects.name));
    return rows.map((r) => toDto(r.project, Number(r.taskCount), Number(r.doneCount)));
  }

  async getRow(userId: number, id: number): Promise<ProjectRow> {
    const row = await this.db.query.projects.findFirst({
      where: and(eq(projects.id, id), eq(projects.userId, userId)),
    });
    if (!row) throw notFound('Project');
    return row;
  }

  async get(userId: number, id: number): Promise<ProjectDto> {
    await this.getRow(userId, id);
    const all = await this.list(userId, true);
    return all.find((p) => p.id === id)!;
  }

  /** Case-insensitive lookup (column collation is _ci). */
  async findByName(userId: number, name: string): Promise<ProjectRow | undefined> {
    return this.db.query.projects.findFirst({
      where: and(eq(projects.userId, userId), eq(projects.name, name.trim())),
    });
  }

  /** Finds a project by name, creating it when allowed. Returns null when missing and not allowed. */
  async findOrCreate(userId: number, name: string, create: boolean): Promise<{ project: ProjectDto; created: boolean } | null> {
    const found = await this.findByName(userId, name);
    if (found) return { project: await this.get(userId, found.id), created: false };
    if (!create) return null;
    return { project: await this.create(userId, { name }), created: true };
  }

  async create(userId: number, input: CreateProjectInput): Promise<ProjectDto> {
    let color = input.color;
    if (!color) {
      const [{ n } = { n: 0 }] = await this.db
        .select({ n: sql<number>`count(*)` })
        .from(projects)
        .where(eq(projects.userId, userId));
      color = PROJECT_COLORS[Number(n) % PROJECT_COLORS.length]!;
    }
    try {
      const [res] = await this.db.insert(projects).values({ userId, name: input.name.trim(), color });
      return this.get(userId, res.insertId);
    } catch (e) {
      if (isDuplicate(e)) throw conflict(`Project "${input.name}" sudah ada`);
      throw e;
    }
  }

  async update(userId: number, id: number, input: UpdateProjectInput): Promise<ProjectDto> {
    const current = await this.getRow(userId, id);
    const patch: Partial<typeof projects.$inferInsert> = {};
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.color !== undefined) patch.color = input.color;
    if (input.archived !== undefined) patch.archivedAt = input.archived ? (current.archivedAt ?? new Date()) : null;
    try {
      await this.db.update(projects).set(patch).where(eq(projects.id, id));
    } catch (e) {
      if (isDuplicate(e)) throw conflict(`Project "${input.name}" sudah ada`);
      throw e;
    }
    return this.get(userId, id);
  }

  /** Deleting a project moves its tasks to the Inbox (FK ON DELETE SET NULL). */
  async remove(userId: number, id: number): Promise<void> {
    await this.getRow(userId, id);
    await this.db.delete(projects).where(eq(projects.id, id));
  }
}
