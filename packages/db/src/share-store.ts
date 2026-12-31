import type { WorkspaceShareReader } from "@v2/capabilities";
import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { user, workspace, workspaceShareLink } from "./schema";

export type ShareDatabase = NodePgDatabase<Record<string, unknown>>;

export type ShareStores = WorkspaceShareReader;

export function shareStores(database: ShareDatabase): ShareStores {
  async function find(workspaceId: string) {
    const rows = await database
      .select({
        workspaceId: workspaceShareLink.workspaceId,
        token: workspaceShareLink.token,
        createdByUserId: workspaceShareLink.createdByUserId,
        createdBy: user.name,
        createdAt: workspaceShareLink.createdAt,
      })
      .from(workspaceShareLink)
      .leftJoin(user, eq(user.id, workspaceShareLink.createdByUserId))
      .where(eq(workspaceShareLink.workspaceId, workspaceId))
      .limit(1);
    const row = rows.at(0);
    if (row === undefined) return null;

    return {
      ...row,
      createdBy: row.createdBy ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  return {
    find,

    async create(input) {
      await database
        .insert(workspaceShareLink)
        .values(input)
        .onConflictDoNothing({ target: workspaceShareLink.workspaceId });
      const stored = await find(input.workspaceId);
      if (stored === null) throw new Error(`No share link was stored for ${input.workspaceId}.`);
      return stored;
    },

    async revoke(workspaceId) {
      const removed = await database
        .delete(workspaceShareLink)
        .where(eq(workspaceShareLink.workspaceId, workspaceId))
        .returning({ workspaceId: workspaceShareLink.workspaceId });

      return removed.length > 0;
    },

    async resolve(token) {
      const rows = await database
        .select({
          id: workspace.id,
          name: workspace.name,
          organizationId: workspace.organizationId,
          docRoomId: workspace.docRoomId,
          canvasRoomId: workspace.canvasRoomId,
          archivedAt: workspace.archivedAt,
        })
        .from(workspaceShareLink)
        .innerJoin(workspace, eq(workspace.id, workspaceShareLink.workspaceId))
        .where(eq(workspaceShareLink.token, token))
        .limit(1);
      const row = rows.at(0);
      if (row === undefined || row.archivedAt !== null) return null;

      return {
        id: row.id,
        name: row.name,
        organizationId: row.organizationId,
        docRoomId: row.docRoomId,
        canvasRoomId: row.canvasRoomId ?? undefined,
        archived: false,
        permission: "view",
      };
    },
  };
}

export function createShareStore(source: DatabaseSource): ShareStores & { close(): Promise<void> } {
  const { database, pool } = resolveDatabase(source);

  return { ...shareStores(database), close: () => pool.end() };
}
