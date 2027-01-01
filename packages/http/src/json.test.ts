import { createServer } from "node:http";
import type { Server } from "node:http";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { MAX_BODY_BYTES, readJson, sendJson } from "./json";

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  server = createServer((request, response) => {
    if (request.url === "/json") {
      sendJson(response, 200, { ok: true });
      return;
    }

    if (request.url === "/empty") {
      sendJson(response, 204, null);
      return;
    }

    if (request.url === "/private") {
      sendJson(response, 200, { ok: true }, { "cache-control": "no-store" });
      return;
    }

    void readJson(request).then(
      (body) => sendJson(response, 200, { body }),
      (error: unknown) =>
        sendJson(response, 400, { error: error instanceof Error ? error.message : "failed" }),
    );
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("the shared JSON answer", () => {
  it("writes a JSON body with its content type and length", async () => {
    const response = await fetch(`${baseUrl}/json`);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(await response.json()).toEqual({ ok: true });
  });

  it("writes a status alone when the body is null", async () => {
    const response = await fetch(`${baseUrl}/empty`);

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
  });

  it("merges the headers a door adds", async () => {
    const response = await fetch(`${baseUrl}/private`);

    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: true });
  });
});

describe("the shared JSON request", () => {
  it("reads a posted body", async () => {
    const response = await fetch(`${baseUrl}/read`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hello: "world" }),
    });

    expect(await response.json()).toEqual({ body: { hello: "world" } });
  });

  it("reads an empty body as null", async () => {
    const response = await fetch(`${baseUrl}/read`, { method: "POST" });

    expect(await response.json()).toEqual({ body: null });
  });

  it("throws on a body over the limit", async () => {
    const response = await fetch(`${baseUrl}/read`, {
      method: "POST",
      body: "a".repeat(MAX_BODY_BYTES + 1),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "The request body is too large." });
  });

  it("throws on malformed JSON", async () => {
    const response = await fetch(`${baseUrl}/read`, { method: "POST", body: "{not json" });

    expect(response.status).toBe(400);
  });
});
