import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";

import { createCanvasSyncService } from "./canvas-sync";

let service: ReturnType<typeof createCanvasSyncService>;
let baseUrl: string;
let dataDir: string;

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "canvas-sync-"));
  service = createCanvasSyncService({ dataDir });
  const port = await service.listen(0);
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await service.destroy();
  rmSync(dataDir, { recursive: true, force: true });
});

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
});
