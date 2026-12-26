import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";

import { createCanvasService } from "./canvas-service";
import { createInMemoryCanvasRoomStateStore } from "./test-support/memory-canvas-room-state";
import { memoryStores } from "./test-support/memory-stores";

let service: ReturnType<typeof createCanvasService>;
let baseUrl: string;
let dataDir: string;

const secret = "canvas-test-secret";
const sharedLeases = memoryStores().leaseStore;
const authorization = { authorization: `Bearer ${secret}`, "content-type": "application/json" };

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "canvas-sync-"));
  service = createCanvasService({
    dataDir,
    secret,
    instanceId: "instance-a",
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

function applyBody(
  idempotencyKey: string,
  ops: unknown[],
  options: { mode?: string; actor?: unknown } = {},
) {
  return JSON.stringify({
    actor: options.actor ?? {
      memberId: "member-1",
      type: "user",
      userId: "user-1",
      organizationId: "org-1",
    },
    idempotencyKey,
    ops,
    ...(options.mode === undefined ? {} : { mode: options.mode }),
  });
}

const createCard = (id: string) => ({
  kind: "create",
  payload: { shapes: [{ type: "geo", id }] },
});

async function openBoard(roomId: string, userId = "user-1"): Promise<WebSocket> {
  const token = service.mintRoomToken({
    audience: "canvas",
    userId,
    roomId,
    organizationId: "org-1",
    permission: "write",
    readOnly: false,
  });
  const socket = new WebSocket(
    `${baseUrl.replace(/^http/, "ws")}/connect/${roomId}?token=${encodeURIComponent(token)}`,
  );
  await new Promise<void>((resolve, reject) => {
    socket.once("open", () => resolve());
    socket.once("error", reject);
  });
  return socket;
}

async function closeSocket(socket: WebSocket): Promise<void> {
  const closed = new Promise<void>((resolve) => socket.once("close", () => resolve()));
  socket.close();
  await closed;
}

async function presenceOf(roomId: string): Promise<number> {
  const response = await fetch(`${baseUrl}/presence/${roomId}`, { headers: authorization });
  const body = (await response.json()) as { boards: number };
  return body.boards;
}

describe("the canvas sync service", () => {
  it("answers health while it is running", async () => {
    const response = await fetch(`${baseUrl}/health`);
    expect(response.ok).toBe(true);
    expect(await response.json()).toEqual({ ok: true, service: "canvas" });
  });

  it("refuses a socket without a valid canvas token", async () => {
    const socket = new WebSocket(
      `${baseUrl.replace(/^http/, "ws")}/connect/room-1?token=not-a-token`,
    );
    const code = await new Promise<number>((resolve) => {
      socket.on("close", (closeCode) => resolve(closeCode));
      socket.on("error", () => resolve(-1));
    });

    expect(code).toBe(4000);
  });

  it("admits a socket with a canvas token for its room", async () => {
    const socket = await openBoard("room-token-room");

    expect(socket.readyState).toBe(WebSocket.OPEN);
    await closeSocket(socket);
  });

  it("refuses snapshot and apply without the service credential", async () => {
    const snapshot = await fetch(`${baseUrl}/snapshot/room-auth`);
    expect(snapshot.status).toBe(401);

    const apply = await fetch(`${baseUrl}/apply/room-auth`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: applyBody("op-1", []),
    });
    expect(apply.status).toBe(401);
  });

  it("applies one verb once and shows it in the snapshot", async () => {
    const response = await fetch(`${baseUrl}/apply/room-apply`, {
      method: "POST",
      headers: authorization,
      body: applyBody("op-apply", [createCard("card-1")]),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ revision: 2, applied: 1, mode: "server" });

    const replay = await fetch(`${baseUrl}/apply/room-apply`, {
      method: "POST",
      headers: authorization,
      body: applyBody("op-apply", [createCard("card-1")]),
    });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ revision: 2, applied: 0, mode: "server" });

    const snapshot = await fetch(`${baseUrl}/snapshot/room-apply`, { headers: authorization });
    const body = (await snapshot.json()) as { content: { shapes: { id: string }[] } };
    expect(body.content.shapes.map((shape) => shape.id)).toEqual(["shape:card-1"]);
  });

  it("applies nothing when a verb is not one this canvas knows", async () => {
    const before = await fetch(`${baseUrl}/snapshot/room-invalid`, { headers: authorization });

    const response = await fetch(`${baseUrl}/apply/room-invalid`, {
      method: "POST",
      headers: authorization,
      body: applyBody("op-invalid", [{ kind: "add-node", payload: {} }]),
    });
    expect(response.status).toBe(400);

    const after = await fetch(`${baseUrl}/snapshot/room-invalid`, { headers: authorization });
    expect(await after.json()).toEqual(await before.json());
  });

  it("refuses a duplicate id rather than rewriting the shape", async () => {
    const response = await fetch(`${baseUrl}/apply/room-duplicate`, {
      method: "POST",
      headers: authorization,
      body: applyBody("op-duplicate", [createCard("card-1")]),
    });
    expect(response.status).toBe(200);

    const duplicate = await fetch(`${baseUrl}/apply/room-duplicate`, {
      method: "POST",
      headers: authorization,
      body: applyBody("op-duplicate-2", [createCard("card-1")]),
    });
    expect(duplicate.status).toBe(400);
    expect(await duplicate.json()).toMatchObject({ code: "invalid-input" });
  });

  it("refuses apply after revoke but keeps the content readable", async () => {
    const apply = await fetch(`${baseUrl}/apply/room-revoke`, {
      method: "POST",
      headers: authorization,
      body: applyBody("op-before-revoke", [createCard("card-1")]),
    });
    expect(apply.status).toBe(200);

    const revoked = await fetch(`${baseUrl}/revoke/room-revoke`, {
      method: "POST",
      headers: authorization,
    });
    expect(revoked.status).toBe(204);

    const refused = await fetch(`${baseUrl}/apply/room-revoke`, {
      method: "POST",
      headers: authorization,
      body: applyBody("op-after-revoke", [createCard("card-2")]),
    });
    expect(refused.status).toBe(409);

    const snapshot = await fetch(`${baseUrl}/snapshot/room-revoke`, { headers: authorization });
    const body = (await snapshot.json()) as { content: { shapes: { id: string }[] } };
    expect(body.content.shapes.map((shape) => shape.id)).toEqual(["shape:card-1"]);
  });

  it("counts the boards connected to a room from its own sockets", async () => {
    const roomId = "room-presence";
    const first = await openBoard(roomId);
    const second = await openBoard(roomId);

    expect(await presenceOf(roomId)).toBe(2);

    await closeSocket(second);
    expect(await presenceOf(roomId)).toBe(1);

    await closeSocket(first);
    expect(await presenceOf(roomId)).toBe(0);
  });

  it("hands the records to an open board and records its ack", async () => {
    const roomId = "room-client";
    const board = await openBoard(roomId);

    const response = await fetch(`${baseUrl}/apply/${roomId}`, {
      method: "POST",
      headers: authorization,
      body: applyBody("op-client", [createCard("card-1")], {
        mode: "client",
        actor: {
          memberId: "member-1",
          type: "agent",
          runId: "run-1",
          organizationId: "org-1",
          userId: "user-1",
        },
      }),
    });
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      revision: number;
      applied: number;
      mode: string;
      expectedRevision: number;
      action: {
        actionId: string;
        shapes: { id: string; meta: Record<string, unknown> }[];
        bindings: unknown[];
        remove: unknown[];
      };
    };

    expect(body).toMatchObject({
      revision: 1,
      applied: 0,
      mode: "client",
      expectedRevision: 1,
      action: { actionId: "op-client", bindings: [], remove: [] },
    });
    expect(body.action.shapes).toHaveLength(1);
    expect(body.action.shapes[0]).toMatchObject({
      id: "shape:card-1",
      meta: { canvasWrittenBy: "agent:run-1", agentAction: "op-client" },
    });

    const acked = await fetch(`${baseUrl}/ack/${roomId}`, {
      method: "POST",
      headers: authorization,
      body: JSON.stringify({ actionId: "op-client", revision: 2 }),
    });
    expect(acked.status).toBe(200);
    expect(await acked.json()).toEqual({ ok: true, applied: true, revision: 2 });

    const stale = await fetch(`${baseUrl}/ack/${roomId}`, {
      method: "POST",
      headers: authorization,
      body: JSON.stringify({ actionId: "op-client", revision: 3 }),
    });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ code: "conflict" });

    await closeSocket(board);
  });

  it("applies on the server when no board is connected", async () => {
    const response = await fetch(`${baseUrl}/apply/room-headless`, {
      method: "POST",
      headers: authorization,
      body: applyBody("op-headless", [createCard("card-1")], {
        actor: {
          memberId: "member-1",
          type: "agent",
          runId: "run-1",
          organizationId: "org-1",
          userId: "user-1",
        },
      }),
    });

    expect(await response.json()).toMatchObject({ mode: "server", applied: 1 });
  }, 15000);

  it("refuses a room another instance holds, naming the holder", async () => {
    await fetch(`${baseUrl}/apply/room-held`, {
      method: "POST",
      headers: authorization,
      body: applyBody("op-hold", []),
    });

    const second = createCanvasService({
      dataDir,
      secret,
      instanceId: "instance-b",
      stateStore: () => createInMemoryCanvasRoomStateStore(),
      leaseStore: sharedLeases,
    });
    const port = await second.listen(0);
    const url = `ws://127.0.0.1:${port}`;
    const token = second.mintRoomToken({
      audience: "canvas",
      userId: "user-1",
      roomId: "room-held",
      organizationId: "org-1",
      permission: "write",
      readOnly: false,
    });

    const socket = new WebSocket(`${url}/connect/room-held?token=${encodeURIComponent(token)}`);
    const closed = await new Promise<{ code: number; reason: string }>((resolve) => {
      socket.on("close", (code, reason) => resolve({ code, reason: reason.toString() }));
      socket.on("error", () => resolve({ code: -1, reason: "" }));
    });

    expect(closed.code).toBe(1013);
    expect(closed.reason).toContain("instance-a");
    await second.destroy();
  });
});
