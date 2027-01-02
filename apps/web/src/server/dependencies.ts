import type {
  BillingGateway,
  ChatQueueStore,
  ChatThreadReader,
  CommentThreadStore,
  MediaRowStore,
  OrganizationGateway,
  PdfExporterPort,
  PersonGateway,
  WorkspaceReader,
  WorkspaceShareReader,
} from "@v2/capabilities";
import type { AuditRecorder, MediaStoragePort, RoomOwnerPort } from "@v2/contracts";
import {
  createActivityStore,
  createCommentThreadStore,
  createMediaStore,
  createShareStore,
  createWorkspaceStore,
} from "@v2/db";
import type { ActivityStores, MediaStore, WorkspaceStore } from "@v2/db";
import { createRoomClient } from "@v2/room-client";
import type { RoomService } from "@v2/room-client";

import { billingGateway } from "./billing/gateway";
import { resolveCanvasService } from "./canvas-service";
import { databaseHandle } from "./database";
import { resolveDocService } from "./doc-service";
import { organizationGateway } from "./identity/organization-gateway";
import { peopleGateway } from "./identity/people-gateway";
import { mediaStorage } from "./media";
import { renderDocumentPdf } from "./pdf/render-document";
import { queueGateway } from "./queue-gateway";
import { threadGateway } from "./thread-gateway";

export type AppDependencies = {
  workspaces: WorkspaceReader;
  rooms: RoomOwnerPort;
  organizations: OrganizationGateway;
  people: PersonGateway;
  billing: BillingGateway;
  threads: ChatThreadReader;
  queues: ChatQueueStore;
  commentThreads: CommentThreadStore;
  media: MediaStoragePort;
  mediaRows: MediaRowStore;
  exporter?: PdfExporterPort;
  activity?: ActivityStores;
  shares: WorkspaceShareReader;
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

  const activityStore = createActivityStore(databaseHandle);
  const shareStore = createShareStore(databaseHandle);

  const workspaces: WorkspaceReader = workspaceStore;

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
    queues: queueGateway(),
    commentThreads: createCommentThreadStore(databaseHandle),
    media: mediaStorage(),
    mediaRows,
    exporter: { document: renderDocumentPdf },
    activity: activityStore,
    shares: shareStore,
    audit: workspaceStore.audit,
  };
  cached = dependencies;
  return dependencies;
}
