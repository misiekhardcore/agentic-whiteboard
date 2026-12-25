import { describe, expect, it, vi } from "vitest";

vi.mock("@/src/server/identity/actor", () => ({
  requireActor: () => Promise.resolve(null),
}));

import { agentApp } from "./agent";

const app = agentApp();

async function call(method: string, path: string, body?: unknown): Promise<Response> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(body);
  }
  return app.fetch(new Request(`http://app.test${path}`, init));
}

describe("agent area signed-out branches", () => {
  it("answers 401 for every endpoint when signed out", async () => {
    expect((await call("GET", "/thread?threadId=t")).status).toBe(401);
    expect(
      (await call("POST", "/turns", { threadId: "t", messageId: "m", text: "hi" })).status,
    ).toBe(401);
    expect((await call("GET", "/queue?threadId=t")).status).toBe(401);
    expect((await call("POST", "/queue", { threadId: "t", action: "pause" })).status).toBe(401);
    expect((await call("GET", "/threads")).status).toBe(401);
    expect((await call("POST", "/threads", {})).status).toBe(401);
    expect((await call("PATCH", "/threads/t", { action: "rename", title: "x" })).status).toBe(401);
    expect((await call("DELETE", "/threads/t")).status).toBe(401);
    expect((await call("POST", "/runs/r/stop")).status).toBe(401);
    expect((await call("GET", "/budget")).status).toBe(401);
    expect(
      (
        await call("POST", "/approvals/decision", {
          runId: "r",
          toolCallId: "c",
          decision: "approve",
        })
      ).status,
    ).toBe(401);
  });
});
