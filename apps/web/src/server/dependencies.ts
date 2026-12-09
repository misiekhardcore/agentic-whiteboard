import type { WorkspaceStatus } from "@v2/contracts";
import { createWorkspaceStore } from "@v2/db";
import type { WorkspaceStore } from "@v2/db";
import { createRoomClient } from "@v2/room-client";
import type { RoomService } from "@v2/room-client";

import { billingGateway } from "./billing/gateway";
import { resolveCanvasService } from "./canvas-service";
import { databaseHandle } from "./database";
import { resolveDocService } from "./doc-service";
import { organizationGateway } from "./identity/organization-gateway";
import { threadGateway } from "./thread-gateway";
import type { AppDependencies } from "./workspace-view";

let store: WorkspaceStore | null = null;
let cached: AppDependencies | null = null;

function asRoomService(service: { httpUrl: string; secret: string } | null): RoomService | null {
  return service === null ? null : { httpUrl: service.httpUrl, secret: service.secret };
}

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

    list: async (accountId: string, options: { includeArchived: boolean }) => {
      const rows = await workspaceStore.list(accountId, options);
      return rows.map((row) => ({
        ...row,
        lastActivityAt: row.lastActivityAt.toISOString(),
        archivedAt: row.archivedAt?.toISOString() ?? null,
      }));
    },

    create: (input: {
      accountId: string;
      name: string;
      createdBy: string | null;
      status?: WorkspaceStatus;
    }) => workspaceStore.create(input),

    setArchived: (input: { id: string; archived: boolean; actorUserId: string | null }) =>
      workspaceStore.setArchived(input),

    update: (input: {
      id: string;
      name?: string;
      description?: string | null;
      status?: WorkspaceStatus;
      actorUserId: string | null;
    }) => workspaceStore.update(input),
  };

  const doc = resolveDocService();
  const canvas = resolveCanvasService();

  const dependencies: AppDependencies = {
    workspaces,
    rooms: createRoomClient({
      doc: asRoomService(doc),
      canvas: asRoomService(canvas),
    }),
    organizations: organizationGateway(),
    billing: billingGateway(),
    threads: threadGateway(),
  };
  cached = dependencies;
  return dependencies;
}
