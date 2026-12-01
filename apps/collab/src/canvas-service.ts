import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:http";

import { isCanvasProjection, isCanvasActor, RoomOwnerError } from "@v2/contracts";
import type { ContentOp, JsonValue } from "@v2/contracts";

import { authorizeServiceRequest } from "./service-secret";

export type CanvasService = {
  listen(port?: number): Promise<number>;
  destroy(): Promise<void>;
};

const HEALTH_PATH = "/health";
const SNAPSHOT_PATH = /^\/snapshot\/([A-Za-z0-9_-]{1,128})$/;
const APPLY_PATH = /^\/apply\/([A-Za-z0-9_-]{1,128})$/;
const SAVE_PATH = /^\/save\/([A-Za-z0-9_-]{1,128})$/;
const REVOKE_PATH = /^\/revoke\/([A-Za-z0-9_-]{1,128})$/;
const MAX_BODY_BYTES = 256 * 1024;

type Stores = {
  rooms: Set<string>;
  state: Map<string, JsonValue>;
  revisions: Map<string, number>;
  revoked: Set<string>;
  applied: Map<string, Map<string, number>>;
  holders: Map<string, string>;
};

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
  });
  response.end(payload);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new Error("The request body is too large.");
    chunks.push(buffer);
  }
  if (size === 0) return null;
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}

function statusOf(error: RoomOwnerError): number {
  switch (error.code) {
    case "invalid-ops":
      return 400;
    case "room-not-found":
      return 404;
    case "room-revoked":
    case "apply-refused":
      return 409;
  }
}

export function createCanvasService({
  stores,
  secret,
  instanceId,
  log = () => undefined,
}: {
  stores: Stores;
  secret: string;
  instanceId: string;
  log?: (message: string) => void;
}): CanvasService {
  void instanceId;
  const server = createServer((request, response) => {
    void handleRequest({ request, response, stores, secret }).catch((error: unknown) => {
      log(`request failed: ${error instanceof Error ? error.message : "unknown error"}`);
      if (!response.writableEnded) {
        sendJson(response, 500, { error: "The canvas service failed the request." });
      }
    });
  });

  return {
    async listen(port = 0) {
      await new Promise<void>((resolve) => server.listen(port, resolve));
      const address = server.address();
      const actual = typeof address === "object" && address !== null ? address.port : port;
      return actual;
    },
    async destroy() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

async function handleRequest({
  request,
  response,
  stores,
  secret,
}: {
  request: IncomingMessage;
  response: ServerResponse;
  stores: Stores;
  secret: string;
}): Promise<void> {
  const path = request.url ?? "/";

  if (request.method === "GET" && path === HEALTH_PATH) {
    sendJson(response, 200, { ok: true, service: "canvas" });
    return;
  }

  const snapshotMatch = request.method === "GET" ? SNAPSHOT_PATH.exec(path) : null;
  const snapshotRoomId = snapshotMatch?.[1];
  if (snapshotRoomId !== undefined) {
    if (
      !authorizeServiceRequest({ authorization: request.headers.authorization ?? null, secret })
    ) {
      sendJson(response, 401, { error: "Not the canvas app." });
      return;
    }
    if (!stores.rooms.has(snapshotRoomId)) {
      sendJson(response, 404, {
        error: "That canvas room does not exist.",
        code: "room-not-found",
      });
      return;
    }
    const content = stores.state.get(snapshotRoomId) ?? { nodes: [], edges: [] };
    const revision = stores.revisions.get(snapshotRoomId) ?? 1;
    sendJson(response, 200, { roomId: snapshotRoomId, revision, content });
    return;
  }

  const applyMatch = request.method === "POST" ? APPLY_PATH.exec(path) : null;
  const applyRoomId = applyMatch?.[1];
  if (applyRoomId !== undefined) {
    if (
      !authorizeServiceRequest({ authorization: request.headers.authorization ?? null, secret })
    ) {
      sendJson(response, 401, { error: "Not the canvas app." });
      return;
    }
    if (!stores.rooms.has(applyRoomId)) {
      sendJson(response, 404, {
        error: "That canvas room does not exist.",
        code: "room-not-found",
      });
      return;
    }
    if (stores.revoked.has(applyRoomId)) {
      sendJson(response, 409, { error: "This canvas room was revoked.", code: "room-revoked" });
      return;
    }

    let raw: unknown;
    try {
      raw = await readJson(request);
    } catch {
      sendJson(response, 400, { error: "Expected a JSON apply request.", code: "invalid-ops" });
      return;
    }

    if (!isRecord(raw)) {
      sendJson(response, 400, { error: "That apply request is malformed.", code: "invalid-ops" });
      return;
    }
    if (!isCanvasActor(raw.actor)) {
      sendJson(response, 400, { error: "That apply request is malformed.", code: "invalid-ops" });
      return;
    }
    if (typeof raw.idempotencyKey !== "string") {
      sendJson(response, 400, { error: "That apply request is malformed.", code: "invalid-ops" });
      return;
    }
    if (!Array.isArray(raw.ops)) {
      sendJson(response, 400, { error: "That apply request is malformed.", code: "invalid-ops" });
      return;
    }

    const actor = raw.actor;
    const idempotencyKey = raw.idempotencyKey;
    const ops = raw.ops as ContentOp[];

    const appliedMap = stores.applied.get(applyRoomId) ?? new Map<string, number>();
    stores.applied.set(applyRoomId, appliedMap);

    const replay = appliedMap.get(idempotencyKey);
    if (replay !== undefined) {
      sendJson(response, 200, { revision: replay, applied: 0 });
      return;
    }

    if (ops.length === 0) {
      const revision = stores.revisions.get(applyRoomId) ?? 1;
      sendJson(response, 200, { revision, applied: 0 });
      return;
    }

    const { planCanvasBatch, actorReference: canvasActorReference } = await import("@v2/contracts");
    const content = stores.state.get(applyRoomId) ?? { nodes: [], edges: [] };
    let plan;
    try {
      plan = planCanvasBatch(isCanvasProjection(content) ? content : { nodes: [], edges: [] }, ops);
    } catch (error) {
      if (error instanceof RoomOwnerError) {
        sendJson(response, statusOf(error), { error: error.message, code: error.code });
        return;
      }
      throw error;
    }

    const writtenBy = canvasActorReference(actor);
    const nextContent = structuredClone(
      isCanvasProjection(content) ? content : { nodes: [], edges: [] },
    );
    // Apply steps
    for (const step of plan) {
      if (step.kind === "add-node") {
        nextContent.nodes.push({
          id: step.node.id,
          kind: step.node.kind,
          x: step.node.x,
          y: step.node.y,
          text: step.node.text,
          updatedBy: writtenBy,
        });
      } else if (step.kind === "replace-node") {
        const idx = nextContent.nodes.findIndex((n) => n.id === step.nodeId);
        if (idx === -1) {
          sendJson(response, 400, { error: "Node disappeared", code: "invalid-ops" });
          return;
        }
        nextContent.nodes[idx] = {
          id: step.node.id,
          kind: step.node.kind,
          x: step.node.x,
          y: step.node.y,
          text: step.node.text,
          updatedBy: writtenBy,
        };
      } else if (step.kind === "add-edge") {
        nextContent.edges.push({
          id: step.edge.id,
          from: step.edge.from,
          to: step.edge.to,
          updatedBy: writtenBy,
        });
      } else {
        const idx = nextContent.edges.findIndex((e) => e.id === step.edgeId);
        if (idx === -1) {
          sendJson(response, 400, { error: "Edge disappeared", code: "invalid-ops" });
          return;
        }
        nextContent.edges[idx] = {
          id: step.edge.id,
          from: step.edge.from,
          to: step.edge.to,
          updatedBy: writtenBy,
        };
      }
    }

    const newRevision = (stores.revisions.get(applyRoomId) ?? 1) + 1;
    stores.state.set(applyRoomId, nextContent);
    stores.revisions.set(applyRoomId, newRevision);
    appliedMap.set(idempotencyKey, newRevision);

    sendJson(response, 200, { revision: newRevision, applied: plan.length });
    return;
  }

  const saveMatch = request.method === "POST" ? SAVE_PATH.exec(path) : null;
  const saveRoomId = saveMatch?.[1];
  if (saveRoomId !== undefined) {
    if (
      !authorizeServiceRequest({ authorization: request.headers.authorization ?? null, secret })
    ) {
      sendJson(response, 401, { error: "Not the canvas app." });
      return;
    }
    if (!stores.rooms.has(saveRoomId)) {
      sendJson(response, 404, {
        error: "That canvas room does not exist.",
        code: "room-not-found",
      });
      return;
    }
    const revision = stores.revisions.get(saveRoomId) ?? 1;
    sendJson(response, 200, { revision });
    return;
  }

  const revokeMatch = request.method === "POST" ? REVOKE_PATH.exec(path) : null;
  const revokedRoomId = revokeMatch?.[1];
  if (revokedRoomId !== undefined) {
    if (
      !authorizeServiceRequest({ authorization: request.headers.authorization ?? null, secret })
    ) {
      sendJson(response, 401, { error: "Not the canvas app." });
      return;
    }
    if (!stores.rooms.has(revokedRoomId)) {
      sendJson(response, 404, {
        error: "That canvas room does not exist.",
        code: "room-not-found",
      });
      return;
    }
    stores.revoked.add(revokedRoomId);
    sendJson(response, 204, null);
    return;
  }

  sendJson(response, 404, { error: "Not found." });
}
