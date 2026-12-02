import { createServer } from "node:http";
import type { Server } from "node:http";

import { RoomOwnerError } from "@v2/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sendJson } from "./json";
import { sendRoomOwnerError, statusForRoomOwnerError } from "./room-error";

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  server = createServer((request, response) => {
    if (request.url === "/missing") {
      sendRoomOwnerError(response, new RoomOwnerError("room-not-found", "Nothing here."));
      return;
    }

    if (request.url === "/invalid") {
      sendRoomOwnerError(response, new RoomOwnerError("invalid-ops", "That batch is invalid."));
      return;
    }

    if (request.url === "/unknown") {
      sendRoomOwnerError(response, new Error("The canvas room is held by instance-b"));
      return;
    }

    sendJson(response, 404, { error: "Not found." });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("the shared room refusal", () => {
  it("maps every owner code to its status", () => {
    expect(statusForRoomOwnerError("invalid-ops")).toBe(400);
    expect(statusForRoomOwnerError("room-not-found")).toBe(404);
    expect(statusForRoomOwnerError("room-revoked")).toBe(409);
    expect(statusForRoomOwnerError("apply-refused")).toBe(409);
  });

  it("answers a missing room with 404 and its code", async () => {
    const response = await fetch(`${baseUrl}/missing`);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Nothing here.", code: "room-not-found" });
  });

  it("answers an invalid batch with 400 and its code", async () => {
    const response = await fetch(`${baseUrl}/invalid`);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "That batch is invalid.",
      code: "invalid-ops",
    });
  });

  it("answers an unclassified error as 409 apply-refused", async () => {
    const response = await fetch(`${baseUrl}/unknown`);

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "The canvas room is held by instance-b",
      code: "apply-refused",
    });
  });
});
