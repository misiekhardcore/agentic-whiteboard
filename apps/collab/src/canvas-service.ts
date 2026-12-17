import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  readApplyRequest,
  revisionNumber,
  verifyRoomToken,
  mintRoomToken as mintRoomTokenOriginal,
} from "@v2/contracts";
import type { ApplyMode } from "@v2/contracts";
import { createSqliteCanvasRoomStateStore } from "@v2/db/canvas-room-state";
import { createSqliteRoomLeaseStore } from "@v2/db/room-lease";
import { readJson, ROOM_ROUTES, sendJson, sendRoomOwnerError } from "@v2/http";
import { WebSocketServer } from "ws";

import { createCanvasRoom } from "./canvas-owner";
import type { CanvasRoom } from "./canvas-owner";
import { createRoomLeases } from "./lease";
import type { RoomLeases } from "./lease";
import { authorizeServiceRequest } from "./service-secret";

export type CanvasServiceOptions = {
  dataDir?: string;
  secret?: string;
  instanceId?: string;
  leaseSeconds?: number;
  port?: number;
};

const DEFAULT_DATA_DIR = join(import.meta.dirname, "sync-data");
const DEFAULT_SECRET = "canvas-sync-development-secret";
const DEFAULT_LEASE_SECONDS = 30;

type RoomEntry = CanvasRoom & {
  roomId: string;
  organizationId: string;
  leases: RoomLeases;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createCanvasService(options: CanvasServiceOptions = {}) {
  const dataDir = options.dataDir ?? DEFAULT_DATA_DIR;
  const secret = options.secret ?? DEFAULT_SECRET;
  const instanceId = options.instanceId ?? `canvas-${process.pid}`;
  const leaseSeconds = options.leaseSeconds ?? DEFAULT_LEASE_SECONDS;
  mkdirSync(dataDir, { recursive: true });

  const rooms = new Map<string, RoomEntry>();
  const writeQueues = new Map<string, Promise<unknown>>();
  const openBoards = new Map<string, number>();

  function boardsIn(roomId: string): number {
    return openBoards.get(roomId) ?? 0;
  }

  function countBoard(roomId: string, delta: 1 | -1): void {
    const next = Math.max(0, boardsIn(roomId) + delta);
    if (next === 0) openBoards.delete(roomId);
    else openBoards.set(roomId, next);
  }

  function closeRoom(roomId: string): void {
    const entry = rooms.get(roomId);
    if (entry === undefined) return;
    rooms.delete(roomId);
    try {
      entry.close();
    } catch (error) {
      console.error("[collab] canvas room close failed", error);
    }
  }

  async function getRoom(roomId: string, organizationId: string): Promise<RoomEntry> {
    const existing = rooms.get(roomId);
    if (existing !== undefined) return existing;

    const db = new DatabaseSync(join(dataDir, `${encodeURIComponent(roomId)}.db`));
    const leases = createRoomLeases({
      store: createSqliteRoomLeaseStore({ db }),
      holder: instanceId,
      ttlSeconds: leaseSeconds,
      log: (message) => console.error(`[collab] ${message}`),
      onLost: closeRoom,
    });
    const state = createSqliteCanvasRoomStateStore(db, roomId);

    const claim = await leases.claim(roomId);
    if (!claim.ok) {
      db.close();
      throw new Error(`The canvas room is held by ${claim.holder ?? "another instance"}`);
    }

    const claimedMeanwhile = rooms.get(roomId);
    if (claimedMeanwhile !== undefined) {
      db.close();
      return claimedMeanwhile;
    }

    let created: CanvasRoom;
    try {
      created = createCanvasRoom({ db, state, roomId, organizationId });
    } catch (error) {
      await leases.release(roomId);
      db.close();
      throw error;
    }

    const entry = { ...created, roomId, organizationId, leases };
    rooms.set(roomId, entry);
    return entry;
  }

  async function withRoom(
    roomId: string,
    organizationId: string,
    response: ServerResponse,
    run: (entry: RoomEntry) => Promise<void> | void,
  ): Promise<void> {
    let entry: RoomEntry;
    try {
      entry = await getRoom(roomId, organizationId);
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
      sendJson(response, 200, { boards: boardsIn(presenceMatch[1]) });
      return;
    }

    const snapshotMatch = request.method === "GET" ? ROOM_ROUTES.snapshot.exec(path) : null;
    if (snapshotMatch?.[1] !== undefined) {
      const roomId = snapshotMatch[1];
      await withRoom(roomId, "", response, async (entry) => {
        const snapshot = await entry.owner.snapshot(entry.owner.reference);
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
        sendJson(response, 400, { error: "Expected a JSON apply request.", code: "invalid-input" });
        return;
      }

      const input = readApplyRequest(raw);
      if (input === null) {
        sendJson(response, 400, {
          error: "That apply request is malformed.",
          code: "invalid-input",
        });
        return;
      }

      const mode = effectiveMode(input.mode, input.actor.type, boardsIn(roomId));

      await withRoom(roomId, input.actor.organizationId, response, async (entry) => {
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

    const ackMatch = request.method === "POST" ? ROOM_ROUTES.ack.exec(path) : null;
    if (ackMatch?.[1] !== undefined) {
      const ackRoomId = ackMatch[1];
      let raw: unknown;
      try {
        raw = await readJson(request);
      } catch {
        sendJson(response, 400, { error: "Expected a JSON ack.", code: "invalid-input" });
        return;
      }

      if (!isRecord(raw) || typeof raw.actionId !== "string" || typeof raw.revision !== "number") {
        sendJson(response, 400, { error: "That ack is malformed.", code: "invalid-input" });
        return;
      }

      const actionId = raw.actionId;
      const revision = raw.revision;
      await withRoom(ackRoomId, "", response, async (entry) => {
        const acked = await entry.owner.ack(entry.owner.reference, { actionId, revision });
        sendJson(response, 200, { ok: true, ...acked });
      });
      return;
    }

    const saveMatch = request.method === "POST" ? ROOM_ROUTES.save.exec(path) : null;
    if (saveMatch?.[1] !== undefined) {
      const saveRoomId = saveMatch[1];
      await withRoom(saveRoomId, "", response, async (entry) => {
        const saved = await entry.owner.save(entry.owner.reference);
        sendJson(response, 200, { revision: revisionNumber(saved.revision) });
      });
      return;
    }

    const revokeMatch = request.method === "POST" ? ROOM_ROUTES.revoke.exec(path) : null;
    if (revokeMatch?.[1] !== undefined) {
      const revokeRoomId = revokeMatch[1];
      await withRoom(revokeRoomId, "", response, async (entry) => {
        await entry.owner.revoke(entry.owner.reference);
        sendJson(response, 204, null);
      });
      return;
    }

    const restoreMatch = request.method === "POST" ? ROOM_ROUTES.restore.exec(path) : null;
    if (restoreMatch?.[1] !== undefined) {
      const restoreRoomId = restoreMatch[1];
      await withRoom(restoreRoomId, "", response, async (entry) => {
        await entry.owner.restore(entry.owner.reference);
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
    void (async () => {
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
        entry = await getRoom(roomId, claims.organizationId);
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
    })();
  });

  let renewal: NodeJS.Timeout | null = null;

  function renewLeases(): void {
    for (const entry of rooms.values()) {
      void entry.leases.renewAll().catch((error: unknown) => {
        console.error("[collab] canvas lease renewal failed", error);
      });
    }
  }

  async function listen(port = options.port ?? 0): Promise<number> {
    const actual = await new Promise<number>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, () => {
        const address = server.address();
        resolve(typeof address === "object" && address !== null ? address.port : port);
      });
    });

    if (renewal === null) {
      renewal = setInterval(renewLeases, Math.max(1, Math.floor((leaseSeconds * 1000) / 2)));
      renewal.unref();
    }

    return actual;
  }

  async function destroy(): Promise<void> {
    if (renewal !== null) {
      clearInterval(renewal);
      renewal = null;
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const [roomId, entry] of rooms) {
      try {
        await entry.leases.release(roomId);
      } catch (error) {
        console.error("[collab] canvas lease release failed", error);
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
    mintRoomToken,
  };
}

export function effectiveMode(
  requested: ApplyMode,
  caller: "user" | "agent",
  boards: number,
): "server" | "client" {
  if (requested !== "auto") return requested;
  return caller === "agent" && boards > 0 ? "client" : "server";
}
