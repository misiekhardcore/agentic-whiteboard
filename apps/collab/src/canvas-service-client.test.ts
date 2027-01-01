import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { TLSyncClient } from "@tldraw/sync-core";
import { atom, createBindingId, createShapeId, createTLStore, createTLSchema } from "tldraw";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";

import { createCanvasService } from "./canvas-service";
import { createInMemoryCanvasRoomStateStore } from "./test-support/memory-canvas-room-state";
import { memoryStores } from "./test-support/memory-stores";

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

let service: ReturnType<typeof createCanvasService>;
let baseUrl: string;
let dataDir: string;

const secret = "canvas-client-test-secret";
const sharedLeases = memoryStores().leaseStore;
const authorization = { authorization: `Bearer ${secret}`, "content-type": "application/json" };

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "canvas-client-"));
  service = createCanvasService({
    dataDir,
    secret,
    instanceId: "client-test",
    stateStore: () => createInMemoryCanvasRoomStateStore(),
    leaseStore: sharedLeases,
  });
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
      organizationId: "org-1",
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
    expect(store.get(createShapeId("card-1"))).toBeUndefined();

    const applied = await fetch(`${baseUrl}/apply/${roomId}`, {
      method: "POST",
      headers: authorization,
      body: JSON.stringify({
        actor: { memberId: "member-1", type: "user", userId: "user-1", organizationId: "org-1" },
        idempotencyKey: "op-live-shape",
        ops: [
          {
            kind: "create",
            payload: {
              shapes: [
                { type: "geo", id: "card-1", x: 120, y: 80 },
                { type: "geo", id: "card-2", x: 400, y: 80 },
                { type: "note", id: "note-1", x: 600, y: 80, text: "Remember" },
                {
                  type: "arrow",
                  id: "arrow-1",
                  x: 120,
                  y: 80,
                  fromId: "card-1",
                  toId: "card-2",
                },
              ],
            },
          },
        ],
      }),
    });
    expect(applied.status).toBe(200);
    expect(await applied.json()).toMatchObject({ revision: 2, applied: 6, mode: "server" });

    await vi.waitFor(
      () => {
        expect(store.get(createShapeId("card-1"))).toBeDefined();
        expect(store.get(createShapeId("card-2"))).toBeDefined();
        expect(store.get(createShapeId("note-1"))).toBeDefined();
        expect(store.get(createShapeId("arrow-1"))).toBeDefined();
      },
      { timeout: 5_000, interval: 50 },
    );

    const arrow = store.get(createShapeId("arrow-1")) as { type: string } | undefined;
    expect(arrow?.type).toBe("arrow");

    const binding = store.get(createBindingId("arrow-1-end")) as
      { typeName: string; fromId: string; toId: string; props: { terminal: string } } | undefined;
    expect(binding).toMatchObject({
      typeName: "binding",
      type: "arrow",
      fromId: "shape:arrow-1",
      toId: "shape:card-2",
      props: { terminal: "end" },
    });

    const note = store.get(createShapeId("note-1")) as { type: string } | undefined;
    expect(note?.type).toBe("note");
    expect(syncError).toBeNull();

    client.close();
    socket.close();
    store.dispose();
  });
});
