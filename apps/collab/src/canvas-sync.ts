import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  isActor,
  RoomOwnerError,
  verifyRoomToken,
  mintRoomToken as mintRoomTokenOriginal,
} from "@v2/contracts";
import type { Actor, ContentOp, RoomOwnerErrorCode } from "@v2/contracts";
import {
  claimCanvasLease,
  clearExpiredCanvasLeases,
  ensureCanvasLeaseTable,
  findCanvasLeaseHolder,
  releaseCanvasLease,
} from "@v2/db/canvas-lease";
import { WebSocketServer } from "ws";

import { createCanvasRoom } from "./canvas-owner";
import type { CanvasRoom } from "./canvas-owner";
import { authorizeServiceRequest } from "./service-secret";

export type CanvasSyncOptions = {
  /** Where the per-room SQLite files live. Created when it is missing. */
  dataDir?: string;
  /** Signs and verifies browser tokens and service requests. */
  secret?: string;
  /** The name other instances see when this one holds a room. */
  instanceId?: string;
  /** How long a room lease stays live without a renewal. */
  leaseSeconds?: number;
  /** A port to bind; 0 asks the operating system for a free one. */
  port?: number;
};

const DEFAULT_DATA_DIR = join(import.meta.dirname, "sync-data");
const DEFAULT_SECRET = "canvas-sync-development-secret";
const DEFAULT_LEASE_SECONDS = 30;
const MAX_BODY_BYTES = 256 * 1024;

const SNAPSHOT_PATH = /^\/snapshot\/([A-Za-z0-9_-]{1,128})$/;
const APPLY_PATH = /^\/apply\/([A-Za-z0-9_-]{1,128})$/;
const SAVE_PATH = /^\/save\/([A-Za-z0-9_-]{1,128})$/;
const REVOKE_PATH = /^\/revoke\/([A-Za-z0-9_-]{1,128})$/;

type RoomEntry = CanvasRoom & {
  roomId: string;
  accountId: string;
  holder: string;
  leaseTimer: NodeJS.Timeout;
};

/**
 * The canvas room owner: tldraw's `TLSocketRoom`, persisted with the SQLite
 * adapter from `@tldraw/sync-core` and reached over `ws`. tldraw owns the
 * record schema and the diffs a client sends; this service owns the token
 * gate, the lease that keeps one instance per room, and the
 * service-authenticated apply the agent needs.
 */
export function createCanvasSyncService(options: CanvasSyncOptions = {}) {
  const dataDir = options.dataDir ?? DEFAULT_DATA_DIR;
  const secret = options.secret ?? DEFAULT_SECRET;
  const instanceId = options.instanceId ?? `canvas-${process.pid}`;
  const leaseSeconds = options.leaseSeconds ?? DEFAULT_LEASE_SECONDS;
  mkdirSync(dataDir, { recursive: true });

  const rooms = new Map<string, RoomEntry>();
  const writeQueues = new Map<string, Promise<unknown>>();

  function getRoom(roomId: string, accountId: string): RoomEntry {
    const existing = rooms.get(roomId);
    if (existing !== undefined) return existing;

    const db = new DatabaseSync(join(dataDir, `${encodeURIComponent(roomId)}.db`));
    acquireLease(db, roomId, instanceId, leaseSeconds);
    const created = createCanvasRoom({ db, roomId, accountId });

    // A lease that is never renewed would expire under a person who is still
    // drawing, letting a second instance take the room. Renew at half the TTL.
    const leaseTimer = setInterval(
      () => {
        try {
          claimCanvasLease(db, roomId, instanceId, Date.now() + leaseSeconds * 1000);
        } catch {
          // The room is being closed; the release path handles the row.
        }
      },
      Math.max(1, Math.floor((leaseSeconds * 1000) / 2)),
    );
    leaseTimer.unref();

    const entry = { ...created, roomId, accountId, holder: instanceId, leaseTimer };
    rooms.set(roomId, entry);
    return entry;
  }

  /** Two applies to one room must not read the same revision and overwrite each other. */
  function serialize<T>(roomId: string, task: () => Promise<T>): Promise<T> {
    const previous = writeQueues.get(roomId) ?? Promise.resolve();
    const next = previous.then(task, task);
    writeQueues.set(
      roomId,
      next.catch(() => undefined),
    );
    return next;
  }

  const server = createServer((req, res) => {
    void handleRequest({ request: req, response: res, secret }).catch((error: unknown) => {
      if (!res.writableEnded)
        sendJson(res, 500, { error: "The canvas service failed the request." });
      console.error("[canvas] request failed", error);
    });
  });

  async function handleRequest({
    request,
    response,
    secret,
  }: {
    request: IncomingMessage;
    response: ServerResponse;
    secret: string;
  }): Promise<void> {
    const path = request.url ?? "/";

    if (request.method === "GET" && path === "/health") {
      sendJson(response, 200, { ok: true, service: "canvas" });
      return;
    }

    if (
      !authorizeServiceRequest({ authorization: request.headers.authorization ?? null, secret })
    ) {
      sendJson(response, 401, { error: "Not the canvas app." });
      return;
    }

    const snapshotMatch = request.method === "GET" ? SNAPSHOT_PATH.exec(path) : null;
    if (snapshotMatch?.[1] !== undefined) {
      try {
        const entry = getRoom(snapshotMatch[1], "");
        const snapshot = await serialize(snapshotMatch[1], () => entry.owner.snapshot());
        sendJson(response, 200, {
          revision: revisionNumber(snapshot.revision),
          content: snapshot.content,
        });
      } catch (error) {
        sendOwnerError(response, error);
      }
      return;
    }

    const applyMatch = request.method === "POST" ? APPLY_PATH.exec(path) : null;
    if (applyMatch?.[1] !== undefined) {
      const roomId = applyMatch[1];
      let raw: unknown;
      try {
        raw = await readJson(request);
      } catch {
        sendJson(response, 400, { error: "Expected a JSON apply request.", code: "invalid-ops" });
        return;
      }

      const input = parseApply(raw);
      if (input === null) {
        sendJson(response, 400, { error: "That apply request is malformed.", code: "invalid-ops" });
        return;
      }

      try {
        const entry = getRoom(roomId, input.actor.accountId);
        const result = await serialize(roomId, () =>
          entry.owner.apply({
            room: entry.owner.reference,
            actor: input.actor,
            idempotencyKey: input.idempotencyKey,
            ops: input.ops,
          }),
        );
        sendJson(response, 200, {
          revision: revisionNumber(result.revision),
          applied: result.applied,
        });
      } catch (error) {
        sendOwnerError(response, error);
      }
      return;
    }

    const saveMatch = request.method === "POST" ? SAVE_PATH.exec(path) : null;
    if (saveMatch?.[1] !== undefined) {
      try {
        const entry = getRoom(saveMatch[1], "");
        const saved = await serialize(saveMatch[1], () => entry.owner.save());
        sendJson(response, 200, { revision: revisionNumber(saved.revision) });
      } catch (error) {
        sendOwnerError(response, error);
      }
      return;
    }

    const revokeMatch = request.method === "POST" ? REVOKE_PATH.exec(path) : null;
    if (revokeMatch?.[1] !== undefined) {
      try {
        const entry = getRoom(revokeMatch[1], "");
        await serialize(revokeMatch[1], () => entry.owner.revoke());
        sendJson(response, 204, null);
      } catch (error) {
        sendOwnerError(response, error);
      }
      return;
    }

    sendJson(response, 404, { error: "Not found." });
  }

  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  wss.on("connection", (ws, req) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const roomId = url.pathname.replace(/^\/connect\//, "").replace(/^\//, "");
    const token = url.searchParams.get("token") ?? "";

    const claims = verifyRoomToken({ token, audience: "canvas", secret });
    if (claims === null || claims.roomId !== roomId) {
      ws.close(4000, "not-authorized");
      return;
    }

    let entry: RoomEntry;
    try {
      entry = getRoom(roomId, claims.accountId);
    } catch (error) {
      ws.close(1013, error instanceof Error ? error.message : "room-held");
      return;
    }

    entry.room.handleSocketConnect({
      sessionId: randomUUID(),
      socket: ws,
      isReadonly: claims.readOnly,
    });
  });

  let url = "";

  async function listen(port = options.port ?? 0): Promise<number> {
    const actual = await new Promise<number>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, () => {
        const address = server.address();
        resolve(typeof address === "object" && address !== null ? address.port : port);
      });
    });
    url = `http://127.0.0.1:${actual}`;
    return actual;
  }

  async function destroy(): Promise<void> {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const [roomId, entry] of rooms) {
      clearInterval(entry.leaseTimer);
      try {
        releaseCanvasLease(entry.db, roomId, instanceId);
      } catch {
        // A room that never created the lease table has nothing to release.
      }
      entry.close();
      rooms.delete(roomId);
    }
  }

  function mintRoomToken(
    args: Omit<Parameters<typeof mintRoomTokenOriginal>[0], "secret">,
  ): string {
    return mintRoomTokenOriginal({ ...args, secret });
  }

  return {
    listen,
    destroy,
    get wsUrl() {
      return url;
    },
    get secret() {
      return secret;
    },
    mintRoomToken,
  };
}

/**
 * A second instance must not open a room another instance is already holding.
 * The row lives in the room's own SQLite file, so the claim survives a restart
 * of this process and the refusal can name the holder.
 */
export function acquireLease(
  db: DatabaseSync,
  roomId: string,
  holder: string,
  leaseSeconds: number,
): void {
  ensureCanvasLeaseTable(db);

  const now = Date.now();
  clearExpiredCanvasLeases(db, now);

  const current = findCanvasLeaseHolder(db, roomId);
  if (current !== null && current !== holder) {
    throw new Error(`The canvas room is held by ${current}`);
  }

  claimCanvasLease(db, roomId, holder, now + leaseSeconds * 1000);
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const payload = body === null ? "" : JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
  });
  response.end(payload);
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

function parseApply(
  value: unknown,
): { actor: Actor; idempotencyKey: string; ops: readonly ContentOp[] } | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;

  const raw = value as Record<string, unknown>;
  if (!isActor(raw.actor)) return null;
  if (typeof raw.idempotencyKey !== "string" || raw.idempotencyKey.length === 0) return null;
  if (!Array.isArray(raw.ops)) return null;

  return {
    actor: raw.actor,
    idempotencyKey: raw.idempotencyKey,
    ops: raw.ops as ContentOp[],
  };
}

function revisionNumber(revision: string): number {
  const match = /^rev-(\d+)$/.exec(revision);
  return match === null ? 0 : Number(match[1]);
}

function sendOwnerError(response: ServerResponse, error: unknown): void {
  if (error instanceof RoomOwnerError) {
    sendJson(response, statusOf(error.code), { error: error.message, code: error.code });
    return;
  }
  sendJson(response, 409, {
    error: error instanceof Error ? error.message : "The canvas room is held elsewhere.",
    code: "apply-refused",
  });
}

function statusOf(code: RoomOwnerErrorCode): number {
  switch (code) {
    case "invalid-ops":
      return 400;
    case "room-not-found":
      return 404;
    case "room-revoked":
      return 409;
    case "apply-refused":
      return 409;
  }
}
