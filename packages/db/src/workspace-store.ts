import { randomUUID } from "node:crypto";

import { isWorkspaceStatus } from "@v2/contracts";
import type { WorkspaceStatus, WorkspaceSurface } from "@v2/contracts";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { ensureDocRoom } from "./doc-room";
import { user, workspace, workspaceActivity } from "./schema";
import type { WorkspaceRow } from "./schema";

/**
 * The slice of a Drizzle database the workspace stores need. A test opens its
 * own PGlite and passes it here, so the query that feeds the index is exercised
 * against real SQL rather than a fake.
 */
export type WorkspaceDatabase = NodePgDatabase<Record<string, never>>;

/** One index row: the workspace plus the facts its card states. */
export type WorkspaceSummaryRow = {
  id: string;
  name: string;
  description: string | null;
  status: WorkspaceStatus;
  surfaces: WorkspaceSurface[];
  lastActivityAt: Date;
  touchedBy: string | null;
};

/** The row a blank create answered. */
export type CreatedWorkspaceRow = {
  id: string;
  name: string;
  status: WorkspaceStatus;
};

export type WorkspaceStores = {
  findById(id: string): Promise<WorkspaceRow | null>;
  listForAccount(
    accountId: string,
    options: { includeArchived: boolean },
  ): Promise<WorkspaceSummaryRow[]>;
  create(input: {
    accountId: string;
    name: string;
    createdBy: string | null;
  }): Promise<CreatedWorkspaceRow>;
  /** Sets or clears `archivedAt` and records the lifecycle change as activity. */
  setArchived(input: { id: string; archived: boolean; actorUserId: string | null }): Promise<void>;
};

export type WorkspaceStore = WorkspaceStores & {
  close(): Promise<void>;
};

/**
 * A thin row accessor. The app maps the row onto the capability's port; it does
 * not import a driver, write SQL or open its own connection.
 *
 * The activity read is one statement for the whole page: the newest row per
 * workspace comes from `DISTINCT ON`, not a query per card. A workspace with no
 * activity falls back to its own update time, which its row proves.
 */
export function workspaceStores(database: WorkspaceDatabase): WorkspaceStores {
  return {
    async findById(id) {
      const rows = await database.select().from(workspace).where(eq(workspace.id, id)).limit(1);
      return rows.at(0) ?? null;
    },

    async listForAccount(accountId, { includeArchived }) {
      const rows = await database
        .select({
          id: workspace.id,
          name: workspace.name,
          description: workspace.description,
          status: workspace.status,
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
          // A workspace always has its document; the canvas joins this list
          // when its slice creates one alongside it.
          surfaces: ["doc"],
          lastActivityAt: activity?.createdAt ?? row.updatedAt,
          touchedBy: activity?.actorName ?? null,
        };
      });
    },

    async setArchived({ id, archived, actorUserId }) {
      const now = new Date();

      // The row and its activity land together, so the index never shows a
      // workspace archived by nobody or a restore that left the banner up.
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

    async create({ accountId, name, createdBy }) {
      const id = randomUUID();
      const docRoomId = randomUUID();

      await database.transaction(async (tx) => {
        await tx.insert(workspace).values({
          id,
          accountId,
          name,
          status: "PLANNING",
          docRoomId,
        });

        // A workspace and its empty document exist together, so the page that
        // opens the new workspace reads a room instead of a missing one.
        await ensureDocRoom(tx, docRoomId);

        // The creation is the first activity, written with the row it describes
        // so the index never shows a workspace nobody created.
        await tx.insert(workspaceActivity).values({
          id: randomUUID(),
          workspaceId: id,
          actorUserId: createdBy,
          kind: "created",
        });
      });

      return { id, name, status: "PLANNING" };
    },
  };
}

/**
 * The stores over a pool the process owns, including one it was handed.
 * `close` ends the pool, so the process has exactly one place to shut it down.
 */
export function createWorkspaceStore(source: DatabaseSource): WorkspaceStore {
  const { database, pool } = resolveDatabase(source);

  return { ...workspaceStores(database), close: () => pool.end() };
}
