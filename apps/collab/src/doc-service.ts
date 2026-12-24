import { randomUUID } from "node:crypto";

import { Server } from "@hocuspocus/server";
import { getRequestListener } from "@hono/node-server";
import {
  auditSummary,
  CHANGE_KEYS,
  readApplyRequest,
  RoomOwnerError,
  topicForOrganization,
} from "@v2/contracts";
import type { Actor, AuditChange, AuditSummary, ChangeAnnouncement } from "@v2/contracts";
import type { DocSnapshotStore, RoomLeaseStore } from "@v2/db/doc-room";
import { statusForRoomOwnerError } from "@v2/http";
import { createApp, serviceAuth } from "@v2/http/app";
import { Hono } from "hono";
import * as Y from "yjs";

import {
  applyDocOps,
  ensureBlockIds,
  projectIdentifiedContent,
  revisionOf,
  restoreDoc,
  revokeDoc,
} from "./doc-blocks";
import { createDocChangeTracker } from "./doc-changes";
import type { DocChange, DocChangeTracker } from "./doc-changes";
import { createRoomLeases } from "./lease";
import type { RoomLeases } from "./lease";
import { createRevisionTracker, DEFAULT_REVISION_DEBOUNCE_MS } from "./revision";
import type { RevisionTracker } from "./revision";
import { authorizeDocConnection, connectionIsReadOnly } from "./token-gate";

export type DocContext = {
  userId: string;
  organizationId: string | null;
  readOnly: boolean;
};

const DEFAULT_RENEW_MS = 10_000;
const SERVICE_ACTOR: DocContext = { userId: "service", organizationId: null, readOnly: false };

type OpenedRoom = {
  document: Y.Doc | null;
  transact(callback: (document: Y.Doc) => void): Promise<void>;
  disconnect(): Promise<void>;
};

export function createDocService({
  snapshots,
  leaseStore,
  secret,
  instanceId,
  log,
  dispatcher,
  debounceMs = 5_000,
  maxDebounceMs = 30_000,
  leaseSeconds = 30,
  renewMs = DEFAULT_RENEW_MS,
  revisionDebounceMs = DEFAULT_REVISION_DEBOUNCE_MS,
}: {
  snapshots: DocSnapshotStore;
  leaseStore: RoomLeaseStore;
  secret: string;
  instanceId: string;
  log: (message: string) => void;
  dispatcher?: { kick(): void };
  debounceMs?: number;
  maxDebounceMs?: number;
  leaseSeconds?: number;
  renewMs?: number;
  revisionDebounceMs?: number;
}) {
  const ctx: { server?: Server<DocContext>; app?: ReturnType<typeof createApp> } = {};

  const leases = createRoomLeases({
    store: leaseStore,
    holder: instanceId,
    ttlSeconds: leaseSeconds,
    log,
    onLost: (roomId) => ctx.server!.hocuspocus.closeConnections(roomId),
  });
  const revisions = createRevisionTracker({ debounceMs: revisionDebounceMs });
  const changes = createDocChangeTracker();

  const server = new Server<DocContext>({
    port: 0,
    stopOnSignals: false,
    quiet: true,
    debounce: debounceMs,
    maxDebounce: maxDebounceMs,

    onRequest({ request, response }) {
      const isUpgrade = (request.headers.upgrade ?? "").toLowerCase() === "websocket";
      if (isUpgrade) {
        return Promise.resolve();
      }

      return new Promise<void>((resolve, reject) => {
        const listener = getRequestListener(ctx.app!.fetch);
        void listener(request, response);
        response.once("finish", () => {
          // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
          reject();
        });
        response.once("close", () => {
          // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
          reject();
        });
      });
    },

    // eslint-disable-next-line @typescript-eslint/require-await
    async onAuthenticate({ token, documentName, connectionConfig }) {
      const decision = authorizeDocConnection({ token, documentName, secret });
      if (!decision.ok) throw new Error(decision.reason);

      connectionConfig.readOnly = connectionIsReadOnly(decision.claims);

      return {
        userId: decision.claims.userId,
        organizationId: decision.claims.organizationId,
        readOnly: connectionConfig.readOnly,
      };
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
      await saveDocument({
        snapshots,
        roomId: documentName,
        state: Y.encodeStateAsUpdate(document),
        pending: personChanges(changes.flush(documentName, "DOC_EDITED")),
        dispatcher,
      });
      log(`stored ${documentName} at revision ${revisionOf(document)}`);
    },

    // eslint-disable-next-line @typescript-eslint/require-await
    async afterLoadDocument({ documentName, document }) {
      revisions.watch(documentName, document);
      changes.watch(documentName, document);
    },

    async afterUnloadDocument({ documentName }) {
      revisions.forget(documentName);
      changes.forget(documentName);
      await leases.release(documentName);
    },

    async onDestroy() {
      revisions.dispose();
      changes.dispose();
      await leases.releaseAll();
    },
  });

  ctx.server = server;
  const instance = server.hocuspocus;

  const app = createApp()
    .get("/health", (c) => c.json({ ok: true, service: "doc" }, 200))
    .use("/snapshot/*", serviceAuth({ secret: () => secret }))
    .use("/apply/*", serviceAuth({ secret: () => secret }))
    .use("/save/*", serviceAuth({ secret: () => secret }))
    .use("/revoke/*", serviceAuth({ secret: () => secret }))
    .use("/restore/*", serviceAuth({ secret: () => secret }))
    .route(
      "/snapshot",
      new Hono({ strict: true }).get("/:roomId", async (c) => {
        const roomId = c.req.param("roomId");
        const stored = await snapshots.load(roomId);
        if (!stored.exists) {
          return c.json({ error: "That document room does not exist.", code: "not-found" }, 404);
        }

        let opened: OpenedRoom;
        try {
          opened = await instance.openDirectConnection(roomId, SERVICE_ACTOR);
        } catch (error) {
          return c.json(
            {
              error:
                error instanceof Error ? error.message : "That document room is held elsewhere.",
              code: "unavailable",
            },
            409,
          );
        }

        if (opened.document === null) {
          await opened.disconnect();
          return c.json(
            { error: "That document room is no longer available.", code: "unavailable" },
            409,
          );
        }

        const room: {
          document: Y.Doc;
          transact(callback: (document: Y.Doc) => void): Promise<void>;
          disconnect(): Promise<void>;
        } = {
          document: opened.document,
          transact: (callback) => opened.transact(callback),
          disconnect: () => opened.disconnect(),
        };

        try {
          return c.json({
            roomId,
            revision: revisionOf(room.document),
            content: projectIdentifiedContent(room.document),
          });
        } finally {
          await room.disconnect();
        }
      }),
    )
    .route(
      "/apply",
      new Hono({ strict: true }).post("/:roomId", async (c) => {
        const roomId = c.req.param("roomId");
        let raw: unknown;
        try {
          raw = await c.req.json();
        } catch {
          return c.json({ error: "Expected a JSON apply request.", code: "invalid-input" }, 400);
        }

        const body = readApplyRequest(raw);
        if (body === null) {
          return c.json({ error: "That apply request is malformed.", code: "invalid-input" }, 400);
        }

        const stored = await snapshots.load(roomId);
        if (!stored.exists) {
          return c.json({ error: "That document room does not exist.", code: "not-found" }, 404);
        }

        let opened: OpenedRoom;
        try {
          opened = await instance.openDirectConnection(roomId, SERVICE_ACTOR);
        } catch (error) {
          return c.json(
            {
              error:
                error instanceof Error ? error.message : "That document room is held elsewhere.",
              code: "unavailable",
            },
            409,
          );
        }

        if (opened.document === null) {
          await opened.disconnect();
          return c.json(
            { error: "That document room is no longer available.", code: "unavailable" },
            409,
          );
        }

        const room = {
          document: opened.document,
          transact: (callback: (document: Y.Doc) => void) => opened.transact(callback),
          disconnect: () => opened.disconnect(),
        };

        try {
          const box: {
            outcome?: { revision: number; applied: number; added: string[]; modified: string[] };
          } = {};

          try {
            await room.transact((document) => {
              box.outcome = applyDocOps(document, body);
            });
          } catch (error) {
            if (error instanceof RoomOwnerError) {
              return c.json(
                { error: error.message, code: error.code },
                statusForRoomOwnerError(error.code) as never,
              );
            }
            throw error;
          }

          const outcome = box.outcome;
          if (outcome === undefined)
            throw new Error("The apply transaction did not produce a result.");

          if (outcome.applied > 0) {
            revisions.markClean(roomId);

            const summary = auditSummary({
              added: outcome.added.length,
              modified: outcome.modified.length,
              ids: [...outcome.added, ...outcome.modified],
            });

            await saveDocument({
              snapshots,
              roomId,
              state: Y.encodeStateAsUpdate(room.document),
              pending:
                summary === null
                  ? []
                  : [
                      actorChange({
                        actor: body.actor,
                        kind: "DOC_EDITED",
                        summary,
                        transactionId: body.idempotencyKey,
                        proposalId: body.proposalId,
                        approvedByUserId: body.approvedByUserId,
                      }),
                    ],
              dispatcher,
            });
          }
          log(`applied ${outcome.applied} operation(s) to ${roomId}`);
          return c.json(outcome);
        } finally {
          await room.disconnect();
        }
      }),
    )
    .route(
      "/save",
      new Hono({ strict: true }).post("/:roomId", async (c) => {
        const roomId = c.req.param("roomId");
        const stored = await snapshots.load(roomId);
        if (!stored.exists) {
          return c.json({ error: "That document room does not exist.", code: "not-found" }, 404);
        }

        let opened: OpenedRoom;
        try {
          opened = await instance.openDirectConnection(roomId, SERVICE_ACTOR);
        } catch (error) {
          return c.json(
            {
              error:
                error instanceof Error ? error.message : "That document room is held elsewhere.",
              code: "unavailable",
            },
            409,
          );
        }

        if (opened.document === null) {
          await opened.disconnect();
          return c.json(
            { error: "That document room is no longer available.", code: "unavailable" },
            409,
          );
        }

        const room = {
          document: opened.document,
          transact: (callback: (document: Y.Doc) => void) => opened.transact(callback),
          disconnect: () => opened.disconnect(),
        };

        try {
          const revision = revisions.flush(roomId, room.document);
          await saveDocument({
            snapshots,
            roomId,
            state: Y.encodeStateAsUpdate(room.document),
            pending: personChanges(changes.flush(roomId, "DOC_SAVED")),
            dispatcher,
          });
          log(`saved ${roomId} at revision ${revision}`);
          return c.json({ revision });
        } finally {
          await room.disconnect();
        }
      }),
    )
    .route(
      "/revoke",
      new Hono({ strict: true }).post("/:roomId", async (c) => {
        const roomId = c.req.param("roomId");
        const stored = await snapshots.load(roomId);
        if (!stored.exists) {
          return c.json({ error: "That document room does not exist.", code: "not-found" }, 404);
        }

        let opened: OpenedRoom;
        try {
          opened = await instance.openDirectConnection(roomId, SERVICE_ACTOR);
        } catch (error) {
          return c.json(
            {
              error:
                error instanceof Error ? error.message : "That document room is held elsewhere.",
              code: "unavailable",
            },
            409,
          );
        }

        if (opened.document === null) {
          await opened.disconnect();
          return c.json(
            { error: "That document room is no longer available.", code: "unavailable" },
            409,
          );
        }

        const room = {
          document: opened.document,
          transact: (callback: (document: Y.Doc) => void) => opened.transact(callback),
          disconnect: () => opened.disconnect(),
        };

        try {
          await room.transact((document) => {
            revokeDoc(document);
          });
          await snapshots.save(roomId, Y.encodeStateAsUpdate(room.document));

          instance.closeConnections(roomId);
          log(`revoked live sessions for ${roomId}`);
          return c.body(null, 204);
        } finally {
          await room.disconnect();
        }
      }),
    )
    .route(
      "/restore",
      new Hono({ strict: true }).post("/:roomId", async (c) => {
        const roomId = c.req.param("roomId");
        const stored = await snapshots.load(roomId);
        if (!stored.exists) {
          return c.json({ error: "That document room does not exist.", code: "not-found" }, 404);
        }

        let opened: OpenedRoom;
        try {
          opened = await instance.openDirectConnection(roomId, SERVICE_ACTOR);
        } catch (error) {
          return c.json(
            {
              error:
                error instanceof Error ? error.message : "That document room is held elsewhere.",
              code: "unavailable",
            },
            409,
          );
        }

        if (opened.document === null) {
          await opened.disconnect();
          return c.json(
            { error: "That document room is no longer available.", code: "unavailable" },
            409,
          );
        }

        const room = {
          document: opened.document,
          transact: (callback: (document: Y.Doc) => void) => opened.transact(callback),
          disconnect: () => opened.disconnect(),
        };

        try {
          await room.transact((document) => {
            restoreDoc(document);
          });
          await snapshots.save(roomId, Y.encodeStateAsUpdate(room.document));
          log(`restored writes for ${roomId}`);
          return c.body(null, 204);
        } finally {
          await room.disconnect();
        }
      }),
    );

  ctx.app = app;

  let renewal: NodeJS.Timeout | null = null;

  return {
    server,
    leases,
    app,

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

type PendingDocChange = {
  kind: "DOC_EDITED" | "DOC_SAVED";
  organizationId: string;
  actorType: "PERSON" | "AGENT";
  actorUserId: string;
  approvedByUserId: string | null;
  runId: string | null;
  proposalId: string | null;
  transactionId: string | null;
  summary: AuditSummary;
};

function personChanges(changes: readonly DocChange[]): PendingDocChange[] {
  return changes.map((change) => ({
    kind: change.kind,
    organizationId: change.organizationId,
    actorType: "PERSON",
    actorUserId: change.actorUserId,
    approvedByUserId: null,
    runId: null,
    proposalId: null,
    transactionId: null,
    summary: change.summary,
  }));
}

function actorChange(input: {
  actor: Actor;
  kind: PendingDocChange["kind"];
  summary: AuditSummary;
  transactionId: string;
  proposalId: string | null;
  approvedByUserId: string | null;
}): PendingDocChange {
  return {
    kind: input.kind,
    organizationId: input.actor.organizationId,
    actorType: input.actor.type === "user" ? "PERSON" : "AGENT",
    actorUserId: input.actor.userId,
    approvedByUserId: input.actor.type === "agent" ? input.approvedByUserId : null,
    runId: input.actor.type === "agent" ? input.actor.runId : null,
    proposalId: input.proposalId,
    transactionId: input.transactionId,
    summary: input.summary,
  };
}

async function saveDocument(input: {
  snapshots: DocSnapshotStore;
  roomId: string;
  state: Uint8Array;
  pending: readonly PendingDocChange[];
  dispatcher?: { kick(): void };
}): Promise<void> {
  if (input.pending.length === 0) {
    await input.snapshots.save(input.roomId, input.state);
    return;
  }

  const target = await input.snapshots.workspaceOf(input.roomId);
  const commitId =
    input.pending.find((entry) => entry.transactionId !== null)?.transactionId ?? randomUUID();
  const rows: AuditChange[] = input.pending.map((entry) => ({
    surface: "DOC",
    kind: entry.kind,
    organizationId: target?.organizationId ?? entry.organizationId,
    workspaceId: target?.workspaceId ?? null,
    targetSurfaceId: input.roomId,
    actorType: entry.actorType,
    actorUserId: entry.actorUserId,
    approvedByUserId: entry.approvedByUserId,
    outcome: "SUCCEEDED",
    durationMs: null,
    runId: entry.runId,
    proposalId: entry.proposalId,
    summary: entry.summary,
    details: null,
    reverts: null,
    transactionId: entry.transactionId ?? commitId,
  }));

  const first = input.pending[0];
  let announcement: ChangeAnnouncement | undefined;
  if (target !== null && first !== undefined) {
    const key = CHANGE_KEYS.workspace(target.workspaceId);
    announcement = {
      surface: "DOC",
      transactionId: commitId,
      topic: topicForOrganization(target.organizationId, first.actorUserId),
      keys: [key],
    };
  }

  await input.snapshots.saveWithChanges(input.roomId, input.state, rows, announcement);
  if (announcement !== undefined) input.dispatcher?.kick();
}

export type DocService = ReturnType<typeof createDocService>;
