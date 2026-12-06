import { createWorkspaceStore } from "@v2/db";
import type { WorkspaceStore } from "@v2/db";
import { createRoomClient } from "@v2/room-client";
import type { RoomService } from "@v2/room-client";

import { billingGateway } from "./billing/gateway";
import { resolveCanvasService } from "./canvas-service";
import { databaseHandle } from "./database";
import { resolveDocService } from "./doc-service";
import { organizationGateway } from "./identity/organization-gateway";
import type { AppDependencies } from "./workspace-view";

let store: WorkspaceStore | null = null;
let cached: AppDependencies | null = null;

function asRoomService(service: { httpUrl: string; secret: string } | null): RoomService | null {
  return service === null ? null : { httpUrl: service.httpUrl, secret: service.secret };
}

/**
 * The ports a capability context needs. The actor is not here: it comes from
 * the request's session through `requireActor`, so a caller cannot choose the
 * tenant a capability acts in.
 *
 * The store reads over the process's one connection pool, so adding a reader
 * never adds a pool.
 */
export function getDependencies(): AppDependencies {
  if (cached !== null) return cached;

  const workspaceStore = store ?? createWorkspaceStore(databaseHandle);
  store = workspaceStore;

  const workspaces = {
    async findById(id: string) {
      const row = await workspaceStore.findById(id);
      if (row === null) return null;
      return {
        id: row.id,
        name: row.name,
        accountId: row.accountId,
        docRoomId: row.docRoomId,
        archived: row.archivedAt !== null,
      };
    },

    listForAccount: async (accountId: string, options: { includeArchived: boolean }) => {
      const rows = await workspaceStore.listForAccount(accountId, options);
      return rows.map((row) => ({ ...row, lastActivityAt: row.lastActivityAt.toISOString() }));
    },

    create: (input: { accountId: string; name: string; createdBy: string | null }) =>
      workspaceStore.create(input),

    setArchived: (input: { id: string; archived: boolean; actorUserId: string | null }) =>
      workspaceStore.setArchived(input),
  };

  // A document room and a canvas room are owned by their own services; the
  // client chooses one by the room's kind.
  const doc = resolveDocService();
  const canvas = resolveCanvasService();

  // The document paths never touch an organization; the headerless gateway
  // answers their context and refuses a write it is asked for.
  const dependencies: AppDependencies = {
    workspaces,
    rooms: createRoomClient({
      doc: asRoomService(doc),
      canvas: asRoomService(canvas),
    }),
    organizations: organizationGateway(),
    billing: billingGateway(),
  };
  cached = dependencies;
  return dependencies;
}
