import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  readApplyRequest,
  verifyRoomToken,
  mintRoomToken as mintRoomTokenOriginal,
} from "@v2/contracts";
import type { ApplyMode } from "@v2/contracts";
import {
  claimCanvasLease,
  clearExpiredCanvasLeases,
  ensureCanvasLeaseTable,
  findCanvasLeaseHolder,
  releaseCanvasLease,
} from "@v2/db/canvas-lease";
import { readJson, ROOM_ROUTES, sendJson, sendRoomOwnerError } from "@v2/http";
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

type RoomEntry = CanvasRoom & {
  roomId: string;
  accountId: string;
  holder: string;
  leaseTimer: NodeJS.Timeout;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The canvas room owner: tldraw's `TLSocketRoom`, persisted with the SQLite
 * adapter and reached over `ws`. The service owns the token gate, the lease,
 * presence from its own sockets, and the service-authenticated apply.
 */
export function createCanvasSyncService(options: CanvasSyncOptions = {}) {
  const dataDir = options.dataDir ?? DEFAULT_DATA_DIR;
  const secret = options.secret ?? DEFAULT_SECRET;
  const instanceId = options.instanceId ?? `canvas-${process.pid}`;
  const leaseSeconds = options.leaseSeconds ?? DEFAULT_LEASE_SECONDS;
  mkdirSync(dataDir, { recursive: true });

  const rooms = new Map<string, RoomEntry>();
  const writeQueues = new Map<string, Promise<unknown>>();
  /** Boards connected per room, counted from the sockets this service owns. */
  const openBoards = new Map<string, number>();

  function boardsIn(roomId: string): number {
    return openBoards.get(roomId) ?? 0;
  }

  function countBoard(roomId: string, delta: 1 | -1): void {
    const next = Math.max(0, boardsIn(roomId) + delta);
    if (next === 0) openBoards.delete(roomId);
    else openBoards.set(roomId, next);
  }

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
  async function withRoom(
    roomId: string,
    accountId: string,
    response: ServerResponse,
    run: (entry: RoomEntry) => Promise<void> | void,
  ): Promise<void> {
    let entry: RoomEntry;
    try {
      entry = getRoom(roomId, accountId);
    } catch (error) {
      sendRoomOwnerError(response, error, "The canvas room is held elsewhere.");
      return;
    }

    try {
      await serialize(roomId, async () => {
        await run(entry);
      });
    } catch (error) {
      if (!response.writableEnded) {
        sendRoomOwnerError(response, error, "The canvas room is held elsewhere.");
      }
    }
  }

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

    const presenceMatch = request.method === "GET" ? ROOM_ROUTES.presence.exec(path) : null;
    if (presenceMatch?.[1] !== undefined) {
      // Presence is the socket count, so asking must not open the room.
      sendJson(response, 200, { boards: boardsIn(presenceMatch[1]) });
      return;
    }

    const snapshotMatch = request.method === "GET" ? ROOM_ROUTES.snapshot.exec(path) : null;
    if (snapshotMatch?.[1] !== undefined) {
      const roomId = snapshotMatch[1];
      await withRoom(roomId, "", response, async (entry) => {
        const snapshot = await entry.owner.snapshot();
        sendJson(response, 200, {
          revision: revisionNumber(snapshot.revision),
          content: snapshot.content,
        });
      });
      return;
    }

    const applyMatch = request.method === "POST" ? ROOM_ROUTES.apply.exec(path) : null;
    if (applyMatch?.[1] !== undefined) {
      const roomId = applyMatch[1];
      let raw: unknown;
      try {
        raw = await readJson(request);
      } catch {
        sendJson(response, 400, { error: "Expected a JSON apply request.", code: "invalid-ops" });
        return;
      }

      const input = readApplyRequest(raw);
      if (input === null) {
        sendJson(response, 400, { error: "That apply request is malformed.", code: "invalid-ops" });
        return;
      }

      const mode = effectiveMode(input.mode, input.actor.type, boardsIn(roomId));

      await withRoom(roomId, input.actor.accountId, response, async (entry) => {
        const result = await entry.owner.apply({
          room: entry.owner.reference,
          actor: input.actor,
          idempotencyKey: input.idempotencyKey,
          ops: input.ops,
          mode,
        });
        sendJson(response, 200, {
          revision: revisionNumber(result.revision),
          applied: result.applied,
          mode: result.mode,
          ...(result.action === undefined ? {} : { action: result.action }),
          ...(result.expectedRevision === undefined
            ? {}
            : { expectedRevision: result.expectedRevision }),
        });
      });
      return;
    }

    const actionMatch = request.method === "GET" ? ROOM_ROUTES.action.exec(path) : null;
    if (actionMatch?.[1] !== undefined && actionMatch[2] !== undefined) {
      const [, actionRoomId, actionId] = actionMatch;
      await withRoom(actionRoomId, "", response, (entry) => {
        sendJson(response, 200, entry.owner.actionState(actionId));
      });
      return;
    }

    const ackMatch = request.method === "POST" ? ROOM_ROUTES.ack.exec(path) : null;
    if (ackMatch?.[1] !== undefined) {
      const ackRoomId = ackMatch[1];
      let raw: unknown;
      try {
        raw = await readJson(request);
      } catch {
        sendJson(response, 400, { error: "Expected a JSON ack.", code: "invalid-ops" });
        return;
      }

      if (!isRecord(raw) || typeof raw.actionId !== "string" || typeof raw.revision !== "number") {
        sendJson(response, 400, { error: "That ack is malformed.", code: "invalid-ops" });
        return;
      }

      const actionId = raw.actionId;
      const revision = raw.revision;
      await withRoom(ackRoomId, "", response, (entry) => {
        sendJson(response, 200, { ok: true, ...entry.owner.ack(actionId, revision) });
      });
      return;
    }

    const saveMatch = request.method === "POST" ? ROOM_ROUTES.save.exec(path) : null;
    if (saveMatch?.[1] !== undefined) {
      const saveRoomId = saveMatch[1];
      await withRoom(saveRoomId, "", response, async (entry) => {
        const saved = await entry.owner.save();
        sendJson(response, 200, { revision: revisionNumber(saved.revision) });
      });
      return;
    }

    const revokeMatch = request.method === "POST" ? ROOM_ROUTES.revoke.exec(path) : null;
    if (revokeMatch?.[1] !== undefined) {
      const revokeRoomId = revokeMatch[1];
      await withRoom(revokeRoomId, "", response, async (entry) => {
        await entry.owner.revoke();
        sendJson(response, 204, null);
      });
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

    countBoard(roomId, 1);
    ws.once("close", () => countBoard(roomId, -1));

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
    openBoards.clear();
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
    presence(roomId: string): number {
      return boardsIn(roomId);
    },
  };
}

/**
 * The mode the room applies in: an agent's write goes to an open board, and
 * everything else is the server's, including a person's own writes.
 */
export function effectiveMode(
  requested: ApplyMode,
  caller: "user" | "agent",
  boards: number,
): "server" | "client" {
  if (requested !== "auto") return requested;
  return caller === "agent" && boards > 0 ? "client" : "server";
}

/**
 * A second instance must not open a room another instance is already holding.
 * The row lives in the room's own SQLite file, so the claim survives a restart.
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

function revisionNumber(revision: string): number {
  const match = /^rev-(\d+)$/.exec(revision);
  return match === null ? 0 : Number(match[1]);
}
