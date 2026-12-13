import { randomUUID } from "node:crypto";

import { isWorkspaceStatus, WORKSPACE_SURFACES } from "@v2/contracts";
import type { AuditRecorder, JsonValue, WorkspaceStatus, WorkspaceSurface } from "@v2/contracts";
import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { recordChange } from "./audit-store";
import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { ensureDocRoom } from "./doc-room";
import { docRoom, docRoomLease, user, workspace, workspaceActivity } from "./schema";
import type { WorkspaceRow } from "./schema";

export type WorkspaceDatabase = NodePgDatabase<Record<string, never>>;

export type WorkspaceAudit = {
  actorType: "PERSON" | "AGENT";
  actorUserId: string | null;
  requestedByUserId: string | null;
  approvedByUserId: string | null;
  runId: string | null;
  proposalId: string | null;
  startedAt: number;
  input: unknown;
};

export type WorkspaceSummaryRow = {
  id: string;
  name: string;
  description: string | null;
  status: WorkspaceStatus;
  surfaces: WorkspaceSurface[];
  lastActivityAt: Date;
  touchedBy: string | null;
  archivedAt: Date | null;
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

export type WorkspaceStores = {
  findById(id: string): Promise<WorkspaceRow | null>;
  list(accountId: string, options: { includeArchived: boolean }): Promise<WorkspaceSummaryRow[]>;
  countActive(accountId: string): Promise<number>;
  createWithinLimit(input: {
    accountId: string;
    name: string;
    description?: string | null;
    createdBy: string | null;
    limit: number | null;
    audit?: WorkspaceAudit;
  }): Promise<CreateWorkspaceResult>;
  restoreWithinLimit(input: {
    id: string;
    accountId: string;
    actorUserId: string | null;
    limit: number | null;
    audit?: WorkspaceAudit;
  }): Promise<RestoreWorkspaceResult>;
  remove(input: {
    id: string;
    accountId: string;
    actorUserId: string | null;
    audit?: WorkspaceAudit;
  }): Promise<void>;
  setArchived(input: {
    id: string;
    archived: boolean;
    actorUserId: string | null;
    audit?: WorkspaceAudit;
  }): Promise<void>;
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
      requestedByUserId: null,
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
  accountId: string;
  workspaceId: string;
  kind: string;
  details: Record<string, JsonValue>;
}) {
  return {
    surface: "WORKSPACE" as const,
    kind: input.kind,
    accountId: input.accountId,
    workspaceId: input.workspaceId,
    targetSurfaceId: null,
    actorType: input.audit.actorType,
    actorUserId: input.audit.actorUserId,
    requestedByUserId: input.audit.requestedByUserId,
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

type AccountLockExecutor = Pick<WorkspaceDatabase, "execute">;

async function lockAccount(executor: AccountLockExecutor, accountId: string): Promise<void> {
  await executor.execute(sql`select pg_advisory_xact_lock(hashtext(${accountId}))`);
}

async function countActiveIn(executor: WorkspaceDatabase, accountId: string): Promise<number> {
  const rows = await executor
    .select({ value: count() })
    .from(workspace)
    .where(and(eq(workspace.accountId, accountId), isNull(workspace.archivedAt)));

  return Number(rows.at(0)?.value ?? 0);
}

export function workspaceStores(database: WorkspaceDatabase): WorkspaceStores {
  return {
    audit: {
      record: (change) => recordChange(database, change),
    },

    async findById(id) {
      const rows = await database.select().from(workspace).where(eq(workspace.id, id)).limit(1);
      return rows.at(0) ?? null;
    },

    async list(accountId, { includeArchived }) {
      const rows = await database
        .select({
          id: workspace.id,
          name: workspace.name,
          description: workspace.description,
          status: workspace.status,
          archivedAt: workspace.archivedAt,
          updatedAt: workspace.updatedAt,
        })
        .from(workspace)
        .where(
          and(
            eq(workspace.accountId, accountId),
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
        .leftJoin(
          user,
          sql`${user.id} = coalesce(${workspaceActivity.actorUserId}, ${workspaceActivity.requestedByUserId})`,
        )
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

      return rows.map((row) => {
        const activity = newest.get(row.id);

        return {
          id: row.id,
          name: row.name,
          description: row.description,
          status: isWorkspaceStatus(row.status) ? row.status : "PLANNING",
          surfaces: [...WORKSPACE_SURFACES],
          lastActivityAt: activity?.createdAt ?? row.updatedAt,
          touchedBy: activity?.actorName ?? null,
          archivedAt: row.archivedAt,
        };
      });
    },

    async setArchived({ id, archived, actorUserId, audit }) {
      const now = new Date();

      await database.transaction(async (tx) => {
        const [current] = await tx.select().from(workspace).where(eq(workspace.id, id)).limit(1);

        if (current === undefined) throw new Error(`No workspace has the id ${id}.`);
        if ((current.archivedAt !== null) === archived) return;

        await tx
          .update(workspace)
          .set({ archivedAt: archived ? now : null, updatedAt: now })
          .where(eq(workspace.id, id));

        await recordChange(
          tx,
          auditRow({
            audit: subjectOf(audit, actorUserId),
            accountId: current.accountId,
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
                accountId: current.accountId,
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

    async countActive(accountId) {
      const rows = await database
        .select({ value: count() })
        .from(workspace)
        .where(and(eq(workspace.accountId, accountId), isNull(workspace.archivedAt)));

      return Number(rows.at(0)?.value ?? 0);
    },

    async createWithinLimit({ accountId, name, description = null, createdBy, limit, audit }) {
      const id = randomUUID();
      const docRoomId = randomUUID();

      return database.transaction(async (tx): Promise<CreateWorkspaceResult> => {
        if (limit !== null) {
          await lockAccount(tx, accountId);
          const held = await countActiveIn(tx, accountId);
          if (held >= limit) return { state: "limit-reached", count: held };
        }

        await tx.insert(workspace).values({
          id,
          accountId,
          name,
          description,
          status: "PLANNING",
          docRoomId,
        });

        await ensureDocRoom(tx, docRoomId);

        await recordChange(
          tx,
          auditRow({
            audit: subjectOf(audit, createdBy),
            accountId,
            workspaceId: id,
            kind: "CREATED",
            details: { name },
          }),
        );

        return { state: "created", workspace: { id, name, status: "PLANNING" } };
      });
    },

    async restoreWithinLimit({ id, accountId, actorUserId, limit, audit }) {
      const now = new Date();

      return database.transaction(async (tx): Promise<RestoreWorkspaceResult> => {
        const [current] = await tx.select().from(workspace).where(eq(workspace.id, id)).limit(1);

        if (current === undefined) throw new Error(`No workspace has the id ${id}.`);
        if (current.accountId !== accountId) {
          throw new Error(`The workspace ${id} does not belong to the account ${accountId}.`);
        }
        if (current.archivedAt === null) return { state: "restored" };

        if (limit !== null) {
          await lockAccount(tx, accountId);
          const held = await countActiveIn(tx, accountId);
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
            accountId,
            workspaceId: id,
            kind: "RESTORED",
            details: { archived: false },
          }),
        );

        return { state: "restored" };
      });
    },

    async remove({ id, accountId, actorUserId, audit }) {
      await database.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(workspace)
          .where(and(eq(workspace.id, id), eq(workspace.accountId, accountId)))
          .limit(1);

        if (current === undefined) throw new Error(`No workspace has the id ${id}.`);

        await tx.delete(docRoomLease).where(eq(docRoomLease.roomId, current.docRoomId));
        await tx.delete(docRoom).where(eq(docRoom.roomId, current.docRoomId));
        await tx.delete(workspace).where(eq(workspace.id, id));

        await recordChange(
          tx,
          auditRow({
            audit: subjectOf(audit, actorUserId),
            accountId: current.accountId,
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
