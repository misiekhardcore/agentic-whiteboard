import { randomUUID } from "node:crypto";

import { isWorkspaceStatus } from "@v2/contracts";
import type { WorkspaceArchiveScope, WorkspaceStatus, WorkspaceSurface } from "@v2/contracts";
import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { ensureDocRoom } from "./doc-room";
import { user, workspace, workspaceActivity } from "./schema";
import type { WorkspaceRow } from "./schema";

export type WorkspaceDatabase = NodePgDatabase<Record<string, never>>;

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

export type WorkspaceStores = {
  findById(id: string): Promise<WorkspaceRow | null>;
  list(
    accountId: string,
    options: { archived: WorkspaceArchiveScope },
  ): Promise<WorkspaceSummaryRow[]>;
  create(input: {
    accountId: string;
    name: string;
    createdBy: string | null;
    status?: WorkspaceStatus;
  }): Promise<CreatedWorkspaceRow>;
  setArchived(input: { id: string; archived: boolean; actorUserId: string | null }): Promise<void>;
  update(input: {
    id: string;
    name?: string;
    description?: string | null;
    status?: WorkspaceStatus;
    actorUserId: string | null;
  }): Promise<UpdatedWorkspaceRow>;
};

export type WorkspaceStore = WorkspaceStores & {
  close(): Promise<void>;
};

export function workspaceStores(database: WorkspaceDatabase): WorkspaceStores {
  return {
    async findById(id) {
      const rows = await database.select().from(workspace).where(eq(workspace.id, id)).limit(1);
      return rows.at(0) ?? null;
    },

    async list(accountId, { archived }) {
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
            archived === "only"
              ? isNotNull(workspace.archivedAt)
              : archived === "include"
                ? undefined
                : isNull(workspace.archivedAt),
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
        .leftJoin(user, eq(user.id, workspaceActivity.actorUserId))
        .where(
          inArray(
            workspaceActivity.workspaceId,
            rows.map((row) => row.id),
          ),
        )
        .orderBy(workspaceActivity.workspaceId, desc(workspaceActivity.createdAt));

      const newest = new Map(activities.map((activity) => [activity.workspaceId, activity]));

      return rows.map((row) => {
        const activity = newest.get(row.id);

        return {
          id: row.id,
          name: row.name,
          description: row.description,
          status: isWorkspaceStatus(row.status) ? row.status : "PLANNING",
          surfaces: ["doc", "canvas"],
          lastActivityAt: activity?.createdAt ?? row.updatedAt,
          touchedBy: activity?.actorName ?? null,
          archivedAt: row.archivedAt,
        };
      });
    },

    async setArchived({ id, archived, actorUserId }) {
      const now = new Date();

      await database.transaction(async (tx) => {
        await tx
          .update(workspace)
          .set({ archivedAt: archived ? now : null, updatedAt: now })
          .where(eq(workspace.id, id));

        await tx.insert(workspaceActivity).values({
          id: randomUUID(),
          workspaceId: id,
          actorUserId,
          kind: archived ? "archived" : "restored",
        });
      });
    },

    async update({ id, name, description, status, actorUserId }) {
      const now = new Date();

      return database.transaction(async (tx) => {
        const [current] = await tx.select().from(workspace).where(eq(workspace.id, id)).limit(1);

        if (current === undefined) throw new Error(`No workspace has the id ${id}.`);

        const nextName = name ?? current.name;
        const nextDescription = description === undefined ? current.description : description;
        const nextStatus =
          status ?? (isWorkspaceStatus(current.status) ? current.status : "PLANNING");

        const kinds: string[] = [];
        if (nextName !== current.name) kinds.push("renamed");
        if (nextDescription !== current.description) kinds.push("described");
        if (nextStatus !== current.status) kinds.push("stage-moved");

        if (kinds.length > 0) {
          await tx
            .update(workspace)
            .set({
              name: nextName,
              description: nextDescription,
              status: nextStatus,
              updatedAt: now,
            })
            .where(eq(workspace.id, id));

          await tx.insert(workspaceActivity).values(
            kinds.map((kind) => ({
              id: randomUUID(),
              workspaceId: id,
              actorUserId,
              kind,
            })),
          );
        }

        return {
          id,
          name: nextName,
          description: nextDescription,
          status: nextStatus,
        };
      });
    },

    async create({ accountId, name, createdBy, status = "PLANNING" }) {
      const id = randomUUID();
      const docRoomId = randomUUID();

      await database.transaction(async (tx) => {
        await tx.insert(workspace).values({
          id,
          accountId,
          name,
          status,
          docRoomId,
        });

        await ensureDocRoom(tx, docRoomId);

        await tx.insert(workspaceActivity).values({
          id: randomUUID(),
          workspaceId: id,
          actorUserId: createdBy,
          kind: "created",
        });
      });

      return { id, name, status };
    },
  };
}

export function createWorkspaceStore(source: DatabaseSource): WorkspaceStore {
  const { database, pool } = resolveDatabase(source);

  return { ...workspaceStores(database), close: () => pool.end() };
}
