import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { NodeSqliteWrapper, SQLiteSyncStorage, TLSocketRoom } from "@tldraw/sync-core";
import { createTLSchema } from "@tldraw/tlschema";
import { verifyRoomToken, mintRoomToken as mintRoomTokenOriginal } from "@v2/contracts";
import { WebSocketServer } from "ws";

export type CanvasSyncOptions = {
  /** Where the per-room SQLite files live. Created when it is missing. */
  dataDir?: string;
  /** Signs and verifies browser tokens. */
  secret?: string;
  /** A port to bind; 0 asks the operating system for a free one. */
  port?: number;
};

type SyncRoom = {
  room: TLSocketRoom;
  db: DatabaseSync;
};

const DEFAULT_DATA_DIR = join(import.meta.dirname, "sync-data");
const DEFAULT_SECRET = "canvas-sync-development-secret";

const rooms = new Map<string, SyncRoom>();

/**
 * The canvas room owner: tldraw's `TLSocketRoom`, persisted with the SQLite
 * adapter from `@tldraw/sync-core` and reached over `ws`. tldraw owns the
 * record schema, the diffs a client sends and the snapshots a room keeps; this
 * service owns only the token gate and the per-room database file.
 */
export function createCanvasSyncService(options: CanvasSyncOptions = {}) {
  const dataDir = options.dataDir ?? DEFAULT_DATA_DIR;
  const secret = options.secret ?? DEFAULT_SECRET;
  mkdirSync(dataDir, { recursive: true });

  function createRoom(roomId: string): SyncRoom {
    const db = new DatabaseSync(join(dataDir, `${encodeURIComponent(roomId)}.db`));
    const sql = new NodeSqliteWrapper(db);
    const storage = new SQLiteSyncStorage({ sql });
    const schema = createTLSchema();
    const room = new TLSocketRoom({ storage, schema });
    return { room, db };
  }

  function getRoom(roomId: string): SyncRoom {
    const existing = rooms.get(roomId);
    if (existing !== undefined) return existing;
    const created = createRoom(roomId);
    rooms.set(roomId, created);
    return created;
  }

  const server = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, service: "canvas" }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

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

    const { room } = getRoom(roomId);
    room.handleSocketConnect({
      sessionId: randomUUID(),
      socket: ws,
      isReadonly: claims.readOnly ?? false,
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
      entry.room.close();
      entry.db.close();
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
