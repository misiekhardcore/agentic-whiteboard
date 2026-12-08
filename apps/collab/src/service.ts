import type { IncomingMessage, ServerResponse } from "node:http";

import { Server } from "@hocuspocus/server";
import { readApplyRequest, RoomOwnerError } from "@v2/contracts";
import type { DocSnapshotStore, RoomLeaseStore } from "@v2/db/doc-room";
import { readJson, ROOM_ROUTES, sendJson, sendRoomOwnerError } from "@v2/http";
import * as Y from "yjs";

import {
  applyDocOps,
  ensureBlockIds,
  projectDocContent,
  revisionOf,
  revokeDoc,
} from "./doc-blocks";
import { createRoomLeases } from "./lease";
import type { RoomLeases } from "./lease";
import { createRevisionTracker, DEFAULT_REVISION_DEBOUNCE_MS } from "./revision";
import type { RevisionTracker } from "./revision";
import { authorizeServiceRequest } from "./service-secret";
import { authorizeDocConnection, connectionIsReadOnly } from "./token-gate";

export type DocContext = {
  userId: string;
  readOnly: boolean;
};

export type DocService = {
  server: Server<DocContext>;
  leases: RoomLeases;
  listen(port?: number): Promise<number>;
  destroy(): Promise<void>;
};

const HEALTH_PATH = "/health";
const DEFAULT_RENEW_MS = 10_000;
const SERVICE_ACTOR: DocContext = { userId: "service", readOnly: false };

type OpenedRoom = {
  document: Y.Doc | null;
  transact(callback: (document: Y.Doc) => void): Promise<void>;
  disconnect(): Promise<void>;
};

type RoomInstance = {
  closeConnections(documentName?: string): void;
  openDirectConnection(documentName: string, context?: DocContext): Promise<OpenedRoom>;
};

export function createDocService({
  snapshots,
  leaseStore,
  secret,
  instanceId,
  log,
  debounceMs = 1_000,
  maxDebounceMs = 5_000,
  leaseSeconds = 30,
  renewMs = DEFAULT_RENEW_MS,
  revisionDebounceMs = DEFAULT_REVISION_DEBOUNCE_MS,
}: {
  snapshots: DocSnapshotStore;
  leaseStore: RoomLeaseStore;
  secret: string;
  instanceId: string;
  log: (message: string) => void;
  debounceMs?: number;
  maxDebounceMs?: number;
  leaseSeconds?: number;
  renewMs?: number;
  revisionDebounceMs?: number;
}): DocService {
  const leases = createRoomLeases({
    store: leaseStore,
    holder: instanceId,
    ttlSeconds: leaseSeconds,
    log,
  });
  const revisions = createRevisionTracker({ debounceMs: revisionDebounceMs });

  const server = new Server<DocContext>({
    port: 0,
    stopOnSignals: false,
    quiet: true,
    debounce: debounceMs,
    maxDebounce: maxDebounceMs,

    onRequest({ request, response, instance }) {
      return new Promise<void>((resolve, reject) => {
        void handleRequest({ request, response, instance, snapshots, secret, log, revisions }).then(
          // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
          () => reject(),
          (error: unknown) => {
            log(`request failed: ${error instanceof Error ? error.message : "unknown error"}`);
            if (!response.writableEnded) {
              sendJson(response, 500, { error: "The document service failed the request." });
            }
            // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
            reject();
          },
        );
      });
    },

    // eslint-disable-next-line @typescript-eslint/require-await
    async onAuthenticate({ token, documentName, connectionConfig }) {
      const decision = authorizeDocConnection({ token, documentName, secret });
      if (!decision.ok) throw new Error(decision.reason);

      connectionConfig.readOnly = connectionIsReadOnly(decision.claims);

      return { userId: decision.claims.userId, readOnly: connectionConfig.readOnly };
    },

    async onLoadDocument({ documentName }) {
      const claim = await leases.claim(documentName);
      if (!claim.ok) {
        throw new Error(
          `Document room "${documentName}" is held by ${claim.holder ?? "another instance"}.`,
        );
      }

      try {
        const snapshot = await snapshots.load(documentName);
        if (!snapshot.exists) await snapshots.ensure(documentName);
        if (snapshot.state === null) return snapshot.state;

        const document = new Y.Doc();
        try {
          Y.applyUpdate(document, snapshot.state);
          const migrated = ensureBlockIds(document);
          const state = migrated ? Y.encodeStateAsUpdate(document) : snapshot.state;

          if (migrated) await snapshots.save(documentName, state);
          return state;
        } finally {
          document.destroy();
        }
      } catch (error) {
        await leases.release(documentName);
        throw error;
      }
    },

    async onStoreDocument({ documentName, document }) {
      await snapshots.save(documentName, Y.encodeStateAsUpdate(document));
      log(`stored ${documentName} at revision ${revisionOf(document)}`);
    },

    // eslint-disable-next-line @typescript-eslint/require-await
    async afterLoadDocument({ documentName, document }) {
      revisions.watch(documentName, document);
    },

    async afterUnloadDocument({ documentName }) {
      revisions.forget(documentName);
      await leases.release(documentName);
    },

    async onDestroy() {
      revisions.dispose();
      await leases.releaseAll();
    },
  });

  let renewal: NodeJS.Timeout | null = null;

  return {
    server,
    leases,

    async listen(port = 0) {
      await server.listen(port);

      renewal = setInterval(() => {
        void leases.renewAll().catch((error: unknown) => {
          log(`lease renewal failed: ${error instanceof Error ? error.message : "unknown error"}`);
        });
      }, renewMs);
      renewal.unref();

      return server.address.port;
    },

    async destroy() {
      if (renewal !== null) {
        clearInterval(renewal);
        renewal = null;
      }
      await server.destroy();
    },
  };
}

async function handleRequest({
  request,
  response,
  instance,
  snapshots,
  secret,
  log,
  revisions,
}: {
  request: IncomingMessage;
  response: ServerResponse;
  instance: RoomInstance;
  snapshots: DocSnapshotStore;
  secret: string;
  log: (message: string) => void;
  revisions: RevisionTracker;
}): Promise<void> {
  const path = request.url ?? "/";

  if (request.method === "GET" && path === HEALTH_PATH) {
    sendJson(response, 200, { ok: true, service: "doc" });
    return;
  }

  const snapshotMatch = request.method === "GET" ? ROOM_ROUTES.snapshot.exec(path) : null;
  const snapshotRoomId = snapshotMatch?.[1];
  if (snapshotRoomId !== undefined) {
    if (!isServiceRequest(request, secret)) {
      sendJson(response, 401, { error: "Not the document app." });
      return;
    }

    const stored = await snapshots.load(snapshotRoomId);
    if (!stored.exists) {
      sendJson(response, 404, {
        error: "That document room does not exist.",
        code: "not-found",
      });
      return;
    }

    await withRoom(instance, snapshotRoomId, response, (room) => {
      sendJson(response, 200, {
        roomId: snapshotRoomId,
        revision: revisionOf(room.document),
        content: projectDocContent(room.document),
      });
    });
    return;
  }

  const applyMatch = request.method === "POST" ? ROOM_ROUTES.apply.exec(path) : null;
  const applyRoomId = applyMatch?.[1];
  if (applyRoomId !== undefined) {
    if (!isServiceRequest(request, secret)) {
      sendJson(response, 401, { error: "Not the document app." });
      return;
    }

    let raw: unknown;
    try {
      raw = await readJson(request);
    } catch {
      sendJson(response, 400, { error: "Expected a JSON apply request.", code: "invalid-input" });
      return;
    }

    const body = readApplyRequest(raw);
    if (body === null) {
      sendJson(response, 400, { error: "That apply request is malformed.", code: "invalid-input" });
      return;
    }

    const stored = await snapshots.load(applyRoomId);
    if (!stored.exists) {
      sendJson(response, 404, {
        error: "That document room does not exist.",
        code: "not-found",
      });
      return;
    }

    await withRoom(instance, applyRoomId, response, async (room) => {
      const box: { outcome?: { revision: number; applied: number } } = {};

      try {
        await room.transact((document) => {
          box.outcome = applyDocOps(document, body);
        });
      } catch (error) {
        if (error instanceof RoomOwnerError) {
          sendRoomOwnerError(response, error);
          return;
        }
        throw error;
      }

      const outcome = box.outcome;
      if (outcome === undefined) throw new Error("The apply transaction did not produce a result.");

      if (outcome.applied > 0) revisions.markClean(applyRoomId);

      await snapshots.save(applyRoomId, Y.encodeStateAsUpdate(room.document));
      log(`applied ${outcome.applied} operation(s) to ${applyRoomId}`);
      sendJson(response, 200, outcome);
    });
    return;
  }

  const saveMatch = request.method === "POST" ? ROOM_ROUTES.save.exec(path) : null;
  const saveRoomId = saveMatch?.[1];
  if (saveRoomId !== undefined) {
    if (!isServiceRequest(request, secret)) {
      sendJson(response, 401, { error: "Not the document app." });
      return;
    }

    const stored = await snapshots.load(saveRoomId);
    if (!stored.exists) {
      sendJson(response, 404, {
        error: "That document room does not exist.",
        code: "not-found",
      });
      return;
    }

    await withRoom(instance, saveRoomId, response, async (room) => {
      const revision = revisions.flush(saveRoomId, room.document);
      await snapshots.save(saveRoomId, Y.encodeStateAsUpdate(room.document));
      log(`saved ${saveRoomId} at revision ${revision}`);
      sendJson(response, 200, { revision });
    });
    return;
  }

  const revokeMatch = request.method === "POST" ? ROOM_ROUTES.revoke.exec(path) : null;
  const revokedRoomId = revokeMatch?.[1];
  if (revokedRoomId !== undefined) {
    if (!isServiceRequest(request, secret)) {
      sendJson(response, 401, { error: "Not the document app." });
      return;
    }

    const stored = await snapshots.load(revokedRoomId);
    if (!stored.exists) {
      sendJson(response, 404, {
        error: "That document room does not exist.",
        code: "not-found",
      });
      return;
    }

    await withRoom(instance, revokedRoomId, response, async (room) => {
      await room.transact((document) => {
        revokeDoc(document);
      });
      await snapshots.save(revokedRoomId, Y.encodeStateAsUpdate(room.document));

      instance.closeConnections(revokedRoomId);
      log(`revoked live sessions for ${revokedRoomId}`);
      sendJson(response, 204, null);
    });
    return;
  }

  sendJson(response, 404, { error: "Not found." });
}

function isServiceRequest(request: IncomingMessage, secret: string): boolean {
  return authorizeServiceRequest({ authorization: request.headers.authorization ?? null, secret });
}

type RoomConnection = {
  document: Y.Doc;
  transact(callback: (document: Y.Doc) => void): Promise<void>;
  disconnect(): Promise<void>;
};

async function withRoom(
  instance: RoomInstance,
  roomId: string,
  response: ServerResponse,
  run: (room: RoomConnection) => Promise<void> | void,
): Promise<void> {
  let opened: OpenedRoom;

  try {
    opened = await instance.openDirectConnection(roomId, SERVICE_ACTOR);
  } catch (error) {
    sendJson(response, 409, {
      error: error instanceof Error ? error.message : "That document room is held elsewhere.",
      code: "unavailable",
    });
    return;
  }

  if (opened.document === null) {
    await opened.disconnect();
    sendJson(response, 409, {
      error: "That document room is no longer available.",
      code: "unavailable",
    });
    return;
  }

  const room: RoomConnection = {
    document: opened.document,
    transact: (callback) => opened.transact(callback),
    disconnect: () => opened.disconnect(),
  };

  try {
    await run(room);
  } finally {
    await room.disconnect();
  }
}
