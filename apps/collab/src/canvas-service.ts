import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { getRequestListener } from "@hono/node-server";
import {
  readApplyRequest,
  revisionNumber,
  RoomOwnerError,
  verifyRoomToken,
  mintRoomToken as mintRoomTokenOriginal,
} from "@v2/contracts";
import type { ApplyMode } from "@v2/contracts";
import { createDatabase } from "@v2/db";
import { canvasRoomStores } from "@v2/db/canvas-room";
import { createSqliteCanvasRoomStateStore } from "@v2/db/canvas-room-state";
import type { CanvasRoomStateStore } from "@v2/db/canvas-room-state";
import { createSqliteRoomLeaseStore } from "@v2/db/room-lease";
import type { RoomLeaseStore } from "@v2/db/room-lease";
import { statusForRoomOwnerError } from "@v2/http";
import { createApp, serviceAuth } from "@v2/http/app";
import { Hono } from "hono";
import type { Context } from "hono";
import { WebSocketServer } from "ws";

import { createCanvasRoom } from "./canvas-owner";
import type { CanvasRoom } from "./canvas-owner";
import { createRoomLeases } from "./lease";
import type { RoomLeases } from "./lease";

export type CanvasServiceOptions = {
  dataDir?: string;
  secret?: string;
  instanceId?: string;
  leaseSeconds?: number;
  port?: number;
  databaseUrl?: string;
  stateStore?: (roomId: string) => CanvasRoomStateStore;
  leaseStore?: RoomLeaseStore;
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

  let stateStoreFactory: ((roomId: string) => CanvasRoomStateStore) | undefined =
    options.stateStore;
  let leaseStore: RoomLeaseStore | undefined = options.leaseStore;
  let databasePool: { end: () => Promise<void> } | undefined;
  if (
    stateStoreFactory === undefined &&
    leaseStore === undefined &&
    options.databaseUrl !== undefined
  ) {
    const created = createDatabase(options.databaseUrl);
    const stores = canvasRoomStores(created.database);
    stateStoreFactory = (roomId) => stores.stateStore(roomId);
    leaseStore = stores.leases;
    databasePool = created.pool;
  }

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
      store: leaseStore !== undefined ? leaseStore : createSqliteRoomLeaseStore({ db }),
      holder: instanceId,
      ttlSeconds: leaseSeconds,
      log: (message) => console.error(`[collab] ${message}`),
      onLost: closeRoom,
    });
    const state =
      stateStoreFactory !== undefined
        ? stateStoreFactory(roomId)
        : createSqliteCanvasRoomStateStore(db, roomId);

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

  async function withRoom<T>(
    roomId: string,
    organizationId: string,
    run: (entry: RoomEntry) => Promise<T> | T,
  ): Promise<{ ok: true; value: T } | { ok: false; error: unknown }> {
    let entry: RoomEntry;
    try {
      entry = await getRoom(roomId, organizationId);
    } catch (error) {
      return { ok: false, error };
    }

    try {
      const value = await serialize(roomId, async () => run(entry));
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error };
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

  const applyApp = new Hono({ strict: true }).post("/:roomId", async (c) => {
    const roomId = c.req.param("roomId");
    let raw: unknown;
    try {
      raw = await c.req.json();
    } catch {
      return c.json({ error: "Expected a JSON apply request.", code: "invalid-input" }, 400);
    }

    const input = readApplyRequest(raw);
    if (input === null) {
      return c.json({ error: "That apply request is malformed.", code: "invalid-input" }, 400);
    }

    const mode = effectiveMode(input.mode, input.actor.type, boardsIn(roomId));

    const result = await withRoom(roomId, input.actor.organizationId, async (entry) => {
      const applied = await entry.owner.apply({
        room: entry.owner.reference,
        actor: input.actor,
        idempotencyKey: input.idempotencyKey,
        ops: input.ops,
        mode,
      });
      return {
        revision: revisionNumber(applied.revision),
        applied: applied.applied,
        mode: applied.mode,
        ...(applied.action === undefined ? {} : { action: applied.action }),
        ...(applied.expectedRevision === undefined
          ? {}
          : { expectedRevision: applied.expectedRevision }),
      };
    });

    if (!result.ok) {
      return roomErrorResponse(c, result.error);
    }
    return c.json(result.value);
  });

  const ackApp = new Hono({ strict: true }).post("/:roomId", async (c) => {
    const roomId = c.req.param("roomId");
    let raw: unknown;
    try {
      raw = await c.req.json();
    } catch {
      return c.json({ error: "Expected a JSON ack.", code: "invalid-input" }, 400);
    }

    if (!isRecord(raw) || typeof raw.actionId !== "string" || typeof raw.revision !== "number") {
      return c.json({ error: "That ack is malformed.", code: "invalid-input" }, 400);
    }

    const actionId = raw.actionId;
    const revision = raw.revision;

    const result = await withRoom(roomId, "", async (entry) => {
      const acked = await entry.owner.ack(entry.owner.reference, { actionId, revision });
      return { ok: true, ...acked };
    });

    if (!result.ok) {
      return roomErrorResponse(c, result.error);
    }
    return c.json(result.value);
  });

  const saveApp = new Hono({ strict: true }).post("/:roomId", async (c) => {
    const roomId = c.req.param("roomId");
    const result = await withRoom(roomId, "", async (entry) => {
      const saved = await entry.owner.save(entry.owner.reference);
      return { revision: revisionNumber(saved.revision) };
    });
    if (!result.ok) {
      return roomErrorResponse(c, result.error);
    }
    return c.json(result.value);
  });

  const revokeApp = new Hono({ strict: true }).post("/:roomId", async (c) => {
    const roomId = c.req.param("roomId");
    const result = await withRoom(roomId, "", async (entry) => {
      await entry.owner.revoke(entry.owner.reference);
      return null;
    });
    if (!result.ok) {
      return roomErrorResponse(c, result.error);
    }
    return c.body(null, 204);
  });

  const restoreApp = new Hono({ strict: true }).post("/:roomId", async (c) => {
    const roomId = c.req.param("roomId");
    const result = await withRoom(roomId, "", async (entry) => {
      await entry.owner.restore(entry.owner.reference);
      return null;
    });
    if (!result.ok) {
      return roomErrorResponse(c, result.error);
    }
    return c.body(null, 204);
  });

  const finalApp = createApp()
    .get("/health", (c) => c.json({ ok: true, service: "canvas" }, 200))
    .use("/presence/*", serviceAuth({ secret: () => secret }))
    .use("/snapshot/*", serviceAuth({ secret: () => secret }))
    .use("/apply/*", serviceAuth({ secret: () => secret }))
    .use("/ack/*", serviceAuth({ secret: () => secret }))
    .use("/save/*", serviceAuth({ secret: () => secret }))
    .use("/revoke/*", serviceAuth({ secret: () => secret }))
    .use("/restore/*", serviceAuth({ secret: () => secret }))
    .route(
      "/presence",
      new Hono({ strict: true }).get("/:roomId", (c) =>
        c.json({ boards: boardsIn(c.req.param("roomId")) }),
      ),
    )
    .route(
      "/snapshot",
      new Hono({ strict: true }).get("/:roomId", async (c) => {
        const roomId = c.req.param("roomId");
        const result = await withRoom(roomId, "", async (entry) => {
          const snapshot = await entry.owner.snapshot(entry.owner.reference);
          return { revision: revisionNumber(snapshot.revision), content: snapshot.content };
        });
        if (!result.ok) {
          return roomErrorResponse(c, result.error);
        }
        const value = result.value as { revision: number; content: unknown };
        return c.json({ revision: value.revision, content: value.content });
      }),
    )
    .route("/apply", applyApp)
    .route("/ack", ackApp)
    .route("/save", saveApp)
    .route("/revoke", revokeApp)
    .route("/restore", restoreApp);

  function roomErrorResponse(c: Context, error: unknown): Response {
    if (error instanceof RoomOwnerError) {
      return c.json(
        { error: error.message, code: error.code },
        statusForRoomOwnerError(error.code) as never,
      );
    }
    return c.json({ error: "The canvas room is held elsewhere.", code: "unavailable" }, 409);
  }

  const wss = new WebSocketServer({ noServer: true });
  const server = createServer((req, res) => {
    void getRequestListener(finalApp.fetch)(req, res);
  });
  server.on("upgrade", (req, socket, head) => {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  wss.on("connection", (ws, req) => {
    void (async () => {
      const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
      const roomId = url.pathname.replace(/^\/connect\//, "").replace(/^\/+/, "");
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
    await databasePool?.end();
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
    app: finalApp,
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
