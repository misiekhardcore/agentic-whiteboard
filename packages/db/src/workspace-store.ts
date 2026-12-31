import { randomUUID } from "node:crypto";

import type { WorkspaceRecord, WorkspaceSummaryRecord } from "@v2/capabilities";
import { isWorkspaceStatus, WORKSPACE_SURFACES } from "@v2/contracts";
import type { AuditRecorder, JsonValue, WorkspaceStatus } from "@v2/contracts";
import { and, asc, count, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { recordChange } from "./audit-store";
import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { ensureDocRoom } from "./doc-room";
import {
  docRoom,
  docRoomLease,
  user,
  workspace,
  workspaceActivity,
  workspaceShareLink,
} from "./schema";
import type { WorkspaceRow } from "./schema";

export type WorkspaceDatabase = NodePgDatabase<Record<string, unknown>>;

export type WorkspaceAudit = {
  actorType: "PERSON" | "AGENT";
  actorUserId: string | null;
  approvedByUserId: string | null;
  runId: string | null;
  proposalId: string | null;
  startedAt: number;
  input: unknown;
};

export type CreatedWorkspaceRow = {
  id: string;
  name: string;
  status: WorkspaceStatus;
};

export type UpdatedWorkspaceRow = {
  id: string;
  name: string;
  description: string | null;
  status: WorkspaceStatus;
};

export type WorkspaceLimitReached = { state: "limit-reached"; count: number };

export type CreateWorkspaceResult =
  { state: "created"; workspace: CreatedWorkspaceRow } | WorkspaceLimitReached;

export type RestoreWorkspaceResult = { state: "restored" } | WorkspaceLimitReached;

export type MoveWorkspaceInput = {
  id: string;
  organizationId: string;
  status: WorkspaceStatus;
  previousId: string | null;
  nextId: string | null;
  actorUserId: string | null;
  audit?: WorkspaceAudit;
};

export type MovedWorkspaceRow = {
  id: string;
  status: WorkspaceStatus;
  position: number;
};

export type WorkspaceStores = {
  findById(id: string): Promise<WorkspaceRecord | null>;
  list(
    organizationId: string,
    options: { includeArchived: boolean },
  ): Promise<WorkspaceSummaryRecord[]>;
  countActive(organizationId: string): Promise<number>;
  createWithinLimit(input: {
    organizationId: string;
    name: string;
    description?: string | null;
    createdBy: string | null;
    limit: number | null;
    audit?: WorkspaceAudit;
  }): Promise<CreateWorkspaceResult>;
  restoreWithinLimit(input: {
    id: string;
    organizationId: string;
    actorUserId: string | null;
    limit: number | null;
    audit?: WorkspaceAudit;
  }): Promise<RestoreWorkspaceResult>;
  remove(input: {
    id: string;
    organizationId: string;
    actorUserId: string | null;
    audit?: WorkspaceAudit;
  }): Promise<void>;
  setArchived(input: {
    id: string;
    archived: boolean;
    actorUserId: string | null;
    audit?: WorkspaceAudit;
  }): Promise<void>;
  move(input: MoveWorkspaceInput): Promise<MovedWorkspaceRow>;
  update(input: {
    id: string;
    name?: string;
    description?: string | null;
    status?: WorkspaceStatus;
    actorUserId: string | null;
    audit?: WorkspaceAudit;
  }): Promise<UpdatedWorkspaceRow>;
  audit: AuditRecorder;
};

export type WorkspaceStore = WorkspaceStores & {
  close(): Promise<void>;
};

function subjectOf(audit: WorkspaceAudit | undefined, actorUserId: string | null): WorkspaceAudit {
  return (
    audit ?? {
      actorType: "PERSON",
      actorUserId,
      approvedByUserId: null,
      runId: null,
      proposalId: null,
      startedAt: Date.now(),
      input: undefined,
    }
  );
}

function auditRow(input: {
  audit: WorkspaceAudit;
  organizationId: string;
  workspaceId: string;
  kind: string;
  details: Record<string, JsonValue>;
}) {
  return {
    surface: "WORKSPACE" as const,
    kind: input.kind,
    organizationId: input.organizationId,
    workspaceId: input.workspaceId,
    targetSurfaceId: null,
    actorType: input.audit.actorType,
    actorUserId: input.audit.actorUserId,
    approvedByUserId: input.audit.approvedByUserId,
    outcome: "SUCCEEDED" as const,
    durationMs: Math.max(0, Date.now() - input.audit.startedAt),
    runId: input.audit.runId,
    proposalId: input.audit.proposalId,
    input: input.audit.input,
    summary: null,
    details: input.details,
    reverts: null,
    transactionId: null,
  };
}

function recordOf(row: WorkspaceRow): WorkspaceRecord {
  return {
    id: row.id,
    name: row.name,
    organizationId: row.organizationId,
    docRoomId: row.docRoomId,
    canvasRoomId: row.canvasRoomId ?? undefined,
    archived: row.archivedAt !== null,
    // Every organization role currently grants edit access to its workspaces.
    permission: "edit",
  };
}

const POSITION_STEP = 1;
const MIN_POSITION_GAP = 1e-6;

type OrganizationLockExecutor = Pick<WorkspaceDatabase, "execute">;

async function lockOrganization(
  executor: OrganizationLockExecutor,
  organizationId: string,
): Promise<void> {
  await executor.execute(sql`select pg_advisory_xact_lock(hashtext(${organizationId}))`);
}

async function lockWorkspace(executor: OrganizationLockExecutor, id: string): Promise<void> {
  await executor.execute(sql`select pg_advisory_xact_lock(hashtext(${id}))`);
}

type MoveExecutor = Pick<WorkspaceDatabase, "execute" | "select" | "update">;

type Neighbour = { id: string; position: number };

async function neighbourOf(
  executor: MoveExecutor,
  input: { id: string | null; organizationId: string; status: WorkspaceStatus; movingId: string },
): Promise<Neighbour | null> {
  if (input.id === null || input.id === input.movingId) return null;

  const rows = await executor
    .select({
      id: workspace.id,
      position: workspace.position,
      status: workspace.status,
      organizationId: workspace.organizationId,
      archivedAt: workspace.archivedAt,
    })
    .from(workspace)
    .where(eq(workspace.id, input.id))
    .limit(1);
  const row = rows.at(0);

  if (row === undefined) return null;
  if (row.organizationId !== input.organizationId) return null;
  if (row.archivedAt !== null) return null;
  if (row.status !== input.status) return null;

  return { id: row.id, position: row.position };
}

async function lockNeighbours(
  executor: MoveExecutor,
  input: {
    organizationId: string;
    previousId: string | null;
    nextId: string | null;
    movingId: string;
  },
): Promise<void> {
  const ids = [input.previousId, input.nextId]
    .filter((id): id is string => id !== null && id !== input.movingId)
    .sort();

  for (const id of new Set(ids)) {
    await executor.execute(
      sql`select ${workspace.id} from ${workspace} where ${workspace.id} = ${id} and ${workspace.organizationId} = ${input.organizationId} for update`,
    );
  }
}

async function nextRowInColumn(
  executor: MoveExecutor,
  input: {
    organizationId: string;
    status: WorkspaceStatus;
    movingId: string;
    after: number | null;
  },
): Promise<Neighbour | null> {
  const rows = await executor
    .select({ id: workspace.id, position: workspace.position })
    .from(workspace)
    .where(
      and(
        eq(workspace.organizationId, input.organizationId),
        eq(workspace.status, input.status),
        isNull(workspace.archivedAt),
        ne(workspace.id, input.movingId),
        input.after === null ? undefined : sql`${workspace.position} > ${input.after}`,
      ),
    )
    .orderBy(asc(workspace.position), asc(workspace.createdAt), asc(workspace.id))
    .limit(1);

  const row = rows.at(0);

  return row === undefined ? null : { id: row.id, position: row.position };
}

async function renumberColumn(
  executor: MoveExecutor,
  input: { organizationId: string; status: WorkspaceStatus },
): Promise<void> {
  const rows = await executor
    .select({ id: workspace.id })
    .from(workspace)
    .where(
      and(
        eq(workspace.organizationId, input.organizationId),
        eq(workspace.status, input.status),
        isNull(workspace.archivedAt),
      ),
    )
    .orderBy(asc(workspace.position), asc(workspace.createdAt), asc(workspace.id));

  for (const [index, row] of rows.entries()) {
    await executor
      .update(workspace)
      .set({ position: index * POSITION_STEP })
      .where(eq(workspace.id, row.id));
  }
}

async function positionBetweenNeighbours(
  executor: MoveExecutor,
  input: {
    organizationId: string;
    status: WorkspaceStatus;
    movingId: string;
    previousId: string | null;
    nextId: string | null;
  },
): Promise<{ position: number; previous: Neighbour | null; next: Neighbour | null }> {
  await lockNeighbours(executor, input);

  let previous = await neighbourOf(executor, {
    id: input.previousId,
    organizationId: input.organizationId,
    status: input.status,
    movingId: input.movingId,
  });
  let next = await neighbourOf(executor, {
    id: input.nextId,
    organizationId: input.organizationId,
    status: input.status,
    movingId: input.movingId,
  });

  if (previous !== null) {
    next = await nextRowInColumn(executor, {
      organizationId: input.organizationId,
      status: input.status,
      movingId: input.movingId,
      after: previous.position,
    });
  } else if (next !== null) {
    next = await nextRowInColumn(executor, {
      organizationId: input.organizationId,
      status: input.status,
      movingId: input.movingId,
      after: null,
    });
  }

  if (previous !== null && next !== null && next.position - previous.position < MIN_POSITION_GAP) {
    await renumberColumn(executor, { organizationId: input.organizationId, status: input.status });
    previous = await neighbourOf(executor, {
      id: previous.id,
      organizationId: input.organizationId,
      status: input.status,
      movingId: input.movingId,
    });
    next = await neighbourOf(executor, {
      id: next.id,
      organizationId: input.organizationId,
      status: input.status,
      movingId: input.movingId,
    });
  }

  if (previous !== null && next !== null) {
    return { position: (previous.position + next.position) / 2, previous, next };
  }
  if (previous !== null) {
    return { position: previous.position + POSITION_STEP, previous, next };
  }
  if (next !== null) {
    return { position: next.position - POSITION_STEP, previous, next };
  }

  const rows = await executor
    .select({ tail: sql<string | null>`max(${workspace.position})` })
    .from(workspace)
    .where(
      and(
        eq(workspace.organizationId, input.organizationId),
        eq(workspace.status, input.status),
        isNull(workspace.archivedAt),
        ne(workspace.id, input.movingId),
      ),
    );
  const tail = rows.at(0)?.tail;

  return {
    position: tail === null || tail === undefined ? 0 : Number(tail) + POSITION_STEP,
    previous,
    next,
  };
}

async function countActiveIn(executor: WorkspaceDatabase, organizationId: string): Promise<number> {
  const rows = await executor
    .select({ value: count() })
    .from(workspace)
    .where(and(eq(workspace.organizationId, organizationId), isNull(workspace.archivedAt)));

  return Number(rows.at(0)?.value ?? 0);
}

export function workspaceStores(database: WorkspaceDatabase): WorkspaceStores {
  return {
    audit: {
      record: (change) => recordChange(database, change),
    },

    async findById(id) {
      const rows = await database.select().from(workspace).where(eq(workspace.id, id)).limit(1);
      const row = rows.at(0);
      return row === undefined ? null : recordOf(row);
    },

    async list(organizationId, { includeArchived }) {
      const rows = await database
        .select({
          id: workspace.id,
          name: workspace.name,
          description: workspace.description,
          status: workspace.status,
          position: workspace.position,
          archivedAt: workspace.archivedAt,
          updatedAt: workspace.updatedAt,
        })
        .from(workspace)
        .where(
          and(
            eq(workspace.organizationId, organizationId),
            includeArchived ? undefined : isNull(workspace.archivedAt),
          ),
        )
        .orderBy(desc(workspace.updatedAt));

      if (rows.length === 0) return [];

      const activities = await database
        .selectDistinctOn([workspaceActivity.workspaceId], {
          workspaceId: workspaceActivity.workspaceId,
          createdAt: workspaceActivity.createdAt,
          actorName: user.name,
        })
        .from(workspaceActivity)
        .leftJoin(user, sql`${user.id} = ${workspaceActivity.actorUserId}`)
        .where(
          inArray(
            workspaceActivity.workspaceId,
            rows.map((row) => row.id),
          ),
        )
        .orderBy(
          workspaceActivity.workspaceId,
          desc(workspaceActivity.createdAt),
          desc(workspaceActivity.sequence),
        );

      const newest = new Map(activities.map((activity) => [activity.workspaceId, activity]));

      const creations = await database
        .selectDistinctOn([workspaceActivity.workspaceId], {
          workspaceId: workspaceActivity.workspaceId,
          actorName: user.name,
        })
        .from(workspaceActivity)
        .leftJoin(user, sql`${user.id} = ${workspaceActivity.actorUserId}`)
        .where(
          and(
            inArray(
              workspaceActivity.workspaceId,
              rows.map((row) => row.id),
            ),
            eq(workspaceActivity.kind, "CREATED"),
          ),
        )
        .orderBy(
          workspaceActivity.workspaceId,
          desc(workspaceActivity.createdAt),
          desc(workspaceActivity.sequence),
        );

      const creators = new Map(creations.map((creation) => [creation.workspaceId, creation]));

      return rows.map((row) => {
        const activity = newest.get(row.id);

        return {
          id: row.id,
          name: row.name,
          description: row.description,
          status: isWorkspaceStatus(row.status) ? row.status : "PLANNING",
          position: row.position,
          surfaces: [...WORKSPACE_SURFACES],
          lastActivityAt: (activity?.createdAt ?? row.updatedAt).toISOString(),
          touchedBy: activity?.actorName ?? null,
          creator: creators.get(row.id)?.actorName ?? null,
          archivedAt: row.archivedAt?.toISOString() ?? null,
        };
      });
    },

    async setArchived({ id, archived, actorUserId, audit }) {
      const now = new Date();

      await database.transaction(async (tx) => {
        const [current] = await tx.select().from(workspace).where(eq(workspace.id, id)).limit(1);

        if (current === undefined) throw new Error(`No workspace has the id ${id}.`);
        if (archived) {
          await tx.delete(workspaceShareLink).where(eq(workspaceShareLink.workspaceId, id));
        }
        if ((current.archivedAt !== null) === archived) return;

        await tx
          .update(workspace)
          .set({ archivedAt: archived ? now : null, updatedAt: now })
          .where(eq(workspace.id, id));

        await recordChange(
          tx,
          auditRow({
            audit: subjectOf(audit, actorUserId),
            organizationId: current.organizationId,
            workspaceId: id,
            kind: archived ? "ARCHIVED" : "RESTORED",
            details: { archived },
          }),
        );
      });
    },

    async update({ id, name, description, status, actorUserId, audit }) {
      const now = new Date();

      return database.transaction(async (tx) => {
        const [current] = await tx.select().from(workspace).where(eq(workspace.id, id)).limit(1);

        if (current === undefined) throw new Error(`No workspace has the id ${id}.`);

        const nextName = name ?? current.name;
        const nextDescription = description === undefined ? current.description : description;
        const nextStatus =
          status ?? (isWorkspaceStatus(current.status) ? current.status : "PLANNING");

        const changes: { kind: string; details: Record<string, JsonValue> }[] = [];
        if (nextName !== current.name) {
          changes.push({ kind: "RENAMED", details: { from: current.name, to: nextName } });
        }
        if (nextDescription !== current.description) {
          changes.push({
            kind: "DESCRIBED",
            details: { from: current.description, to: nextDescription },
          });
        }
        if (nextStatus !== current.status) {
          changes.push({
            kind: "STAGE_MOVED",
            details: { from: current.status, to: nextStatus },
          });
        }

        if (changes.length > 0) {
          await tx
            .update(workspace)
            .set({
              name: nextName,
              description: nextDescription,
              status: nextStatus,
              updatedAt: now,
            })
            .where(eq(workspace.id, id));

          const subject = subjectOf(audit, actorUserId);
          for (const change of changes) {
            await recordChange(
              tx,
              auditRow({
                audit: subject,
                organizationId: current.organizationId,
                workspaceId: id,
                kind: change.kind,
                details: change.details,
              }),
            );
          }
        }

        return {
          id,
          name: nextName,
          description: nextDescription,
          status: nextStatus,
        };
      });
    },

    async countActive(organizationId) {
      const rows = await database
        .select({ value: count() })
        .from(workspace)
        .where(and(eq(workspace.organizationId, organizationId), isNull(workspace.archivedAt)));

      return Number(rows.at(0)?.value ?? 0);
    },

    async createWithinLimit({ organizationId, name, description = null, createdBy, limit, audit }) {
      const id = randomUUID();
      const docRoomId = randomUUID();
      const canvasRoomId = id;

      return database.transaction(async (tx): Promise<CreateWorkspaceResult> => {
        if (limit !== null) {
          await lockOrganization(tx, organizationId);
          const held = await countActiveIn(tx, organizationId);
          if (held >= limit) return { state: "limit-reached", count: held };
        }

        const position = await positionBetweenNeighbours(tx, {
          organizationId,
          status: "PLANNING",
          movingId: id,
          previousId: null,
          nextId: null,
        });

        await tx.insert(workspace).values({
          id,
          organizationId,
          name,
          description,
          status: "PLANNING",
          position: position.position,
          docRoomId,
          canvasRoomId,
        });

        await ensureDocRoom(tx, docRoomId);

        await recordChange(
          tx,
          auditRow({
            audit: subjectOf(audit, createdBy),
            organizationId,
            workspaceId: id,
            kind: "CREATED",
            details: { name },
          }),
        );

        return { state: "created", workspace: { id, name, status: "PLANNING" } };
      });
    },

    async move({ id, organizationId, status, previousId, nextId, actorUserId, audit }) {
      const now = new Date();

      return database.transaction(async (tx): Promise<MovedWorkspaceRow> => {
        await lockWorkspace(tx, id);

        const [current] = await tx.select().from(workspace).where(eq(workspace.id, id)).limit(1);

        if (current === undefined) throw new Error(`No workspace has the id ${id}.`);
        if (current.organizationId !== organizationId) {
          throw new Error(
            `The workspace ${id} does not belong to the organization ${organizationId}.`,
          );
        }

        const target = await positionBetweenNeighbours(tx, {
          organizationId,
          status,
          movingId: id,
          previousId,
          nextId,
        });
        const stageChanged = current.status !== status;
        const update = stageChanged
          ? { status, position: target.position, updatedAt: now }
          : { status, position: target.position };

        await tx.update(workspace).set(update).where(eq(workspace.id, id));

        if (stageChanged) {
          await recordChange(
            tx,
            auditRow({
              audit: subjectOf(audit, actorUserId),
              organizationId,
              workspaceId: id,
              kind: "STAGE_MOVED",
              details: {
                from: current.status,
                to: status,
                previousId: target.previous?.id ?? null,
                nextId: target.next?.id ?? null,
              },
            }),
          );
        }

        return { id, status, position: target.position };
      });
    },

    async restoreWithinLimit({ id, organizationId, actorUserId, limit, audit }) {
      const now = new Date();

      return database.transaction(async (tx): Promise<RestoreWorkspaceResult> => {
        const [current] = await tx.select().from(workspace).where(eq(workspace.id, id)).limit(1);

        if (current === undefined) throw new Error(`No workspace has the id ${id}.`);
        if (current.organizationId !== organizationId) {
          throw new Error(
            `The workspace ${id} does not belong to the organization ${organizationId}.`,
          );
        }
        if (current.archivedAt === null) return { state: "restored" };

        if (limit !== null) {
          await lockOrganization(tx, organizationId);
          const held = await countActiveIn(tx, organizationId);
          if (held >= limit) return { state: "limit-reached", count: held };
        }

        await tx
          .update(workspace)
          .set({ archivedAt: null, updatedAt: now })
          .where(eq(workspace.id, id));

        await recordChange(
          tx,
          auditRow({
            audit: subjectOf(audit, actorUserId),
            organizationId,
            workspaceId: id,
            kind: "RESTORED",
            details: { archived: false },
          }),
        );

        return { state: "restored" };
      });
    },

    async remove({ id, organizationId, actorUserId, audit }) {
      await database.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(workspace)
          .where(and(eq(workspace.id, id), eq(workspace.organizationId, organizationId)))
          .limit(1);

        if (current === undefined) throw new Error(`No workspace has the id ${id}.`);

        await tx.delete(docRoomLease).where(eq(docRoomLease.roomId, current.docRoomId));
        await tx.delete(docRoom).where(eq(docRoom.roomId, current.docRoomId));
        await tx.delete(workspaceShareLink).where(eq(workspaceShareLink.workspaceId, id));
        await tx.delete(workspace).where(eq(workspace.id, id));

        await recordChange(
          tx,
          auditRow({
            audit: subjectOf(audit, actorUserId),
            organizationId: current.organizationId,
            workspaceId: id,
            kind: "DELETED",
            details: { name: current.name },
          }),
        );
      });
    },
  };
}

export function createWorkspaceStore(source: DatabaseSource): WorkspaceStore {
  const { database, pool } = resolveDatabase(source);

  return { ...workspaceStores(database), close: () => pool.end() };
}
