import type {
  BillingGateway,
  ChatThreadReader,
  MediaRowStore,
  OrganizationGateway,
  PersonGateway,
  WorkspaceReader,
} from "@v2/capabilities";
import type { AuditRecorder, MediaStoragePort, RoomOwnerPort } from "@v2/contracts";
import { createMediaStore, createWorkspaceStore } from "@v2/db";
import type { MediaStore, WorkspaceStore } from "@v2/db";
import { createRoomClient } from "@v2/room-client";
import type { RoomService } from "@v2/room-client";

import { billingGateway } from "./billing/gateway";
import { resolveCanvasService } from "./canvas-service";
import { databaseHandle } from "./database";
import { resolveDocService } from "./doc-service";
import { organizationGateway } from "./identity/organization-gateway";
import { peopleGateway } from "./identity/people-gateway";
import { mediaStorage } from "./media";
import { threadGateway } from "./thread-gateway";

export type AppDependencies = {
  workspaces: WorkspaceReader;
  rooms: RoomOwnerPort;
  organizations: OrganizationGateway;
  people: PersonGateway;
  billing: BillingGateway;
  threads: ChatThreadReader;
  media: MediaStoragePort;
  mediaRows: MediaRowStore;
  audit?: AuditRecorder;
};

let store: WorkspaceStore | null = null;
let mediaStore: MediaStore | null = null;
let cached: AppDependencies | null = null;

function asRoomService(service: { httpUrl: string; secret: string } | null): RoomService | null {
  return service === null ? null : { httpUrl: service.httpUrl, secret: service.secret };
}

export function getDependencies(): AppDependencies {
  if (cached !== null) return cached;

  const workspaceStore = store ?? createWorkspaceStore(databaseHandle);
  store = workspaceStore;

  const mediaRows = mediaStore ?? createMediaStore(databaseHandle);
  mediaStore = mediaRows;

  const workspaces: WorkspaceReader = {
    async findById(id) {
      const row = await workspaceStore.findById(id);
      if (row === null) return null;
      return {
        id: row.id,
        name: row.name,
        accountId: row.accountId,
        docRoomId: row.docRoomId,
        canvasRoomId: row.canvasRoomId ?? undefined,
        archived: row.archivedAt !== null,
      };
    },

    list: async (accountId, options) => {
      const rows = await workspaceStore.list(accountId, options);
      return rows.map((row) => ({
        ...row,
        lastActivityAt: row.lastActivityAt.toISOString(),
        archivedAt: row.archivedAt?.toISOString() ?? null,
      }));
    },

    countActive: (accountId) => workspaceStore.countActive(accountId),

    createWithinLimit: (input) => workspaceStore.createWithinLimit(input),

    restoreWithinLimit: (input) => workspaceStore.restoreWithinLimit(input),

    remove: (input) => workspaceStore.remove(input),

    setArchived: (input) => workspaceStore.setArchived(input),

    move: (input) => workspaceStore.move(input),

    update: (input) => workspaceStore.update(input),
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
    people: peopleGateway(),
    billing: billingGateway(),
    threads: threadGateway(),
    media: mediaStorage(),
    mediaRows,
    audit: workspaceStore.audit,
  };
  cached = dependencies;
  return dependencies;
}
