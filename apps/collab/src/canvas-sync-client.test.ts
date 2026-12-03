import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { TLSyncClient } from "@tldraw/sync-core";
import { createCanvasArrowBinding, createCanvasShape } from "@v2/contracts";
import { atom, createTLStore, createTLSchema } from "tldraw";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";

import { createCanvasSyncService } from "./canvas-sync";

/**
 * The browser's client adapter needs `window`; this is the same protocol over
 * Node's WebSocket, so the test can hold a real connection to the room.
 */
type StatusEvent = { status: "online" | "offline" } | { status: "error"; reason: string };

class NodeSyncSocket {
  connectionStatus: "online" | "offline" | "error" = "offline";

  private socket: WebSocket | null = null;
  private closed = false;
  private readonly receiveListeners = new Set<(message: unknown) => void>();
  private readonly statusListeners = new Set<(event: StatusEvent) => void>();

  constructor(private readonly url: string) {
    this.connect();
  }

  onReceiveMessage = (callback: (message: unknown) => void): (() => void) => {
    this.receiveListeners.add(callback);
    return () => this.receiveListeners.delete(callback);
  };

  onStatusChange = (callback: (event: StatusEvent) => void): (() => void) => {
    this.statusListeners.add(callback);
    return () => this.statusListeners.delete(callback);
  };

  sendMessage(message: unknown): void {
    this.socket?.send(JSON.stringify(message));
  }

  restart(): void {
    this.socket?.close();
    this.connect();
  }

  close(): void {
    this.closed = true;
    this.socket?.close();
  }

  private connect(): void {
    const socket = new WebSocket(this.url);
    this.socket = socket;

    socket.on("open", () => {
      this.setStatus("online");
    });
    socket.on("message", (data) => {
      const text = Array.isArray(data)
        ? Buffer.concat(data).toString("utf8")
        : Buffer.from(data as ArrayBuffer).toString("utf8");
      const message = JSON.parse(text) as unknown;
      for (const listener of this.receiveListeners) listener(message);
    });
    socket.on("close", () => {
      if (!this.closed) this.setStatus("offline");
    });
    socket.on("error", () => {
      if (!this.closed) this.setStatus("error");
    });
  }

  private setStatus(status: "online" | "offline" | "error"): void {
    this.connectionStatus = status;
    const event: StatusEvent =
      status === "error" ? { status, reason: "connection failed" } : { status };
    for (const listener of this.statusListeners) listener(event);
  }
}

let service: ReturnType<typeof createCanvasSyncService>;
let baseUrl: string;
let dataDir: string;

const secret = "canvas-client-test-secret";
const authorization = { authorization: `Bearer ${secret}`, "content-type": "application/json" };

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "canvas-client-"));
  service = createCanvasSyncService({ dataDir, secret, instanceId: "client-test" });
  const port = await service.listen(0);
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await service.destroy();
  rmSync(dataDir, { recursive: true, force: true });
});

describe("a canvas board that is already open", () => {
  it("shows a server-side apply without reconnecting or refetching", async () => {
    const roomId = "room-open-board";
    const token = service.mintRoomToken({
      audience: "canvas",
      userId: "user-1",
      roomId,
      accountId: "account-1",
      permission: "write",
      readOnly: false,
    });

    const store = createTLStore({ schema: createTLSchema() });
    const socket = new NodeSyncSocket(
      `${baseUrl.replace(/^http/, "ws")}/connect/${roomId}?token=${encodeURIComponent(token)}`,
    );

    let syncError: string | null = null;
    let onLoaded: () => void = () => undefined;
    const loaded = new Promise<void>((resolve) => {
      onLoaded = resolve;
    });

    const client = new TLSyncClient({
      // The store is the public surface a board renders from, so the assertion
      // is about what the open board would draw, not a server-side read.
      store,
      socket: socket as never,
      presence: atom("presence", null),
      onLoad: () => onLoaded(),
      onSyncError: (reason) => {
        syncError = reason;
      },
    });

    await loaded;
    expect(syncError).toBeNull();
    expect(store.get("shape:card-1" as never)).toBeUndefined();

    const applied = await fetch(`${baseUrl}/apply/${roomId}`, {
      method: "POST",
      headers: authorization,
      body: JSON.stringify({
        actor: { type: "user", userId: "user-1", accountId: "account-1" },
        idempotencyKey: "op-live-shape",
        ops: [
          {
            kind: "create-shapes",
            payload: {
              shapes: [
                createCanvasShape({ id: "card-1", type: "geo", x: 120, y: 80 }, "user:user-1"),
                createCanvasShape({ id: "card-2", type: "geo", x: 400, y: 80 }, "user:user-1"),
                createCanvasShape({ id: "note-1", type: "note", x: 600, y: 80 }, "user:user-1"),
                createCanvasShape(
                  {
                    id: "arrow-1",
                    type: "arrow",
                    x: 120,
                    y: 80,
                    props: { end: { x: 280, y: 0 } },
                  },
                  "user:user-1",
                ),
              ],
            },
          },
          {
            kind: "create-bindings",
            payload: {
              bindings: [createCanvasArrowBinding({ fromId: "arrow-1", toId: "card-2" })],
            },
          },
        ],
      }),
    });
    expect(applied.status).toBe(200);
    expect(await applied.json()).toEqual({ revision: 2, applied: 5 });

    // No reload, no new socket, no snapshot request: the diff arrives on the
    // connection this board already holds.
    await vi.waitFor(
      () => {
        expect(store.get("shape:card-1" as never)).toBeDefined();
        expect(store.get("shape:card-2" as never)).toBeDefined();
        expect(store.get("shape:note-1" as never)).toBeDefined();
        expect(store.get("shape:arrow-1" as never)).toBeDefined();
      },
      { timeout: 5_000, interval: 50 },
    );

    const arrow = store.get("shape:arrow-1" as never) as { type: string } | undefined;
    expect(arrow?.type).toBe("arrow");

    // The binding is a record on the same store the board draws from, so the
    // arrow it names follows the shape it attaches to.
    const binding = store.get("binding:arrow-1-end" as never) as
      { typeName: string; fromId: string; toId: string; props: { terminal: string } } | undefined;
    expect(binding).toMatchObject({
      typeName: "binding",
      type: "arrow",
      fromId: "shape:arrow-1",
      toId: "shape:card-2",
      props: { terminal: "end" },
    });

    const note = store.get("shape:note-1" as never) as { type: string } | undefined;
    expect(note?.type).toBe("note");
    expect(syncError).toBeNull();

    client.close();
    socket.close();
    store.dispose();
  });
});
