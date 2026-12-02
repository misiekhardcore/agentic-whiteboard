import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createCanvasShape } from "@v2/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";

import { createCanvasSyncService } from "./canvas-sync";

let service: ReturnType<typeof createCanvasSyncService>;
let baseUrl: string;
let dataDir: string;

const secret = "canvas-test-secret";
const authorization = { authorization: `Bearer ${secret}`, "content-type": "application/json" };

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "canvas-sync-"));
  service = createCanvasSyncService({ dataDir, secret, instanceId: "instance-a" });
  const port = await service.listen(0);
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await service.destroy();
  rmSync(dataDir, { recursive: true, force: true });
});

function applyBody(idempotencyKey: string, ops: unknown[]) {
  return JSON.stringify({
    actor: { type: "user", userId: "user-1", accountId: "account-1" },
    idempotencyKey,
    ops,
  });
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
    const roomId = "room-token-room";
    const token = service.mintRoomToken({
      audience: "canvas",
      userId: "user-1",
      roomId,
      accountId: "account-1",
      permission: "write",
      readOnly: false,
    });
    const socket = new WebSocket(
      `${baseUrl.replace(/^http/, "ws")}/connect/${roomId}?token=${encodeURIComponent(token)}`,
    );

    const opened = await new Promise<boolean>((resolve) => {
      socket.on("open", () => resolve(true));
      socket.on("close", () => resolve(false));
      socket.on("error", () => resolve(false));
    });

    expect(opened).toBe(true);
    socket.close();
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

  it("applies a batch once and shows it in the snapshot", async () => {
    const ops = [
      {
        kind: "create-shapes",
        payload: { shapes: [createCanvasShape({ id: "card-1", type: "geo" }, "user:user-1")] },
      },
    ];

    const first = await fetch(`${baseUrl}/apply/room-apply`, {
      method: "POST",
      headers: authorization,
      body: applyBody("op-apply", ops),
    });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ revision: 2, applied: 1 });

    const replay = await fetch(`${baseUrl}/apply/room-apply`, {
      method: "POST",
      headers: authorization,
      body: applyBody("op-apply", ops),
    });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ revision: 2, applied: 0 });

    const snapshot = await fetch(`${baseUrl}/snapshot/room-apply`, { headers: authorization });
    const body = (await snapshot.json()) as { content: { shapes: { id: string }[] } };
    expect(body.content.shapes.map((shape) => shape.id)).toEqual(["shape:card-1"]);
  });

  it("applies nothing when a batch contains an invalid operation", async () => {
    const before = await fetch(`${baseUrl}/snapshot/room-invalid`, { headers: authorization });

    const response = await fetch(`${baseUrl}/apply/room-invalid`, {
      method: "POST",
      headers: authorization,
      body: applyBody("op-invalid", [
        {
          kind: "create-shapes",
          payload: {
            shapes: [createCanvasShape({ id: "valid-card", type: "geo" }, "user:user-1")],
          },
        },
        { kind: "create-shapes", payload: { shapes: [{ id: "bad id!" }] } },
      ]),
    });
    expect(response.status).toBe(400);

    const after = await fetch(`${baseUrl}/snapshot/room-invalid`, { headers: authorization });
    expect(await after.json()).toEqual(await before.json());
  });

  it("refuses apply after revoke but keeps the content readable", async () => {
    const apply = await fetch(`${baseUrl}/apply/room-revoke`, {
      method: "POST",
      headers: authorization,
      body: applyBody("op-before-revoke", [
        {
          kind: "create-shapes",
          payload: { shapes: [createCanvasShape({ id: "card-1", type: "geo" }, "user:user-1")] },
        },
      ]),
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
      body: applyBody("op-after-revoke", [
        {
          kind: "create-shapes",
          payload: { shapes: [createCanvasShape({ id: "card-2", type: "geo" }, "user:user-1")] },
        },
      ]),
    });
    expect(refused.status).toBe(409);

    const snapshot = await fetch(`${baseUrl}/snapshot/room-revoke`, { headers: authorization });
    const body = (await snapshot.json()) as { content: { shapes: { id: string }[] } };
    expect(body.content.shapes.map((shape) => shape.id)).toEqual(["shape:card-1"]);
  });

  it("refuses a room another instance holds, naming the holder", async () => {
    await fetch(`${baseUrl}/apply/room-held`, {
      method: "POST",
      headers: authorization,
      body: applyBody("op-hold", []),
    });

    const second = createCanvasSyncService({
      dataDir,
      secret,
      instanceId: "instance-b",
    });
    const port = await second.listen(0);
    const url = `ws://127.0.0.1:${port}`;
    const token = second.mintRoomToken({
      audience: "canvas",
      userId: "user-1",
      roomId: "room-held",
      accountId: "account-1",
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
