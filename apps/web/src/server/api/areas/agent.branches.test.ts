import { describe, expect, it, vi } from "vitest";

const ada = {
  actor: { memberId: "member-1", type: "user", userId: "user-ada", organizationId: "user-ada" },
  person: { name: "Ada", email: "ada@example.com", emailVerified: true },
  organization: { id: "user-ada", name: "Ada", personal: true },
  role: null,
};

vi.mock("@/src/server/identity/actor", () => ({
  requireActor: () => Promise.resolve(ada),
}));

vi.mock("@/src/server/agent-runs", () => ({
  loadThread: () =>
    Promise.resolve({
      state: "ready",
      thread: { runId: null, messages: [], status: "idle", abortReason: null },
    }),
  openTurn: () => Promise.resolve({ state: "opened", runId: "run-1", retry: false }),
  forwardTurn: () => Promise.resolve(new Response("stream", { status: 200 })),
  decideApproval: () => Promise.resolve({ state: "decided", runStatus: "idle" }),
  stopRun: () => Promise.resolve("stopped"),
}));

vi.mock("@/src/server/chat-queue", () => ({
  listQueue: () => Promise.resolve({ state: "ready", value: { items: [] } }),
  addQueueItem: () => Promise.resolve({ state: "ready", value: { item: { id: "q1" } } }),
  editQueueItem: () => Promise.resolve({ state: "ready", value: { item: { id: "q1" } } }),
  removeQueueItem: () => Promise.resolve({ state: "ready", value: { itemId: "q1" } }),
  reorderQueue: () => Promise.resolve({ state: "ready", value: { items: [] } }),
  sendQueueItemNow: () => Promise.resolve({ state: "ready", value: { item: { id: "q1" } } }),
  resumeQueue: () => Promise.resolve({ state: "ready", value: { paused: false } }),
  pauseQueue: () => Promise.resolve({ state: "ready", value: { paused: true } }),
}));

vi.mock("@/src/server/chat-threads", () => ({
  listThreads: () => Promise.resolve({ state: "ready", value: { threads: [], cursor: null } }),
  createThread: () => Promise.resolve({ state: "ready", value: { id: "t1" } }),
  renameThread: () => Promise.resolve({ state: "ready", value: { id: "t1" } }),
  archiveThread: () => Promise.resolve({ state: "ready", value: { id: "t1" } }),
  restoreThread: () => Promise.resolve({ state: "ready", value: { id: "t1" } }),
  deleteThread: () => Promise.resolve({ state: "ready", value: { id: "t1" } }),
  branchThread: () => Promise.resolve({ state: "ready", value: { id: "t2" } }),
}));

vi.mock("@/src/server/capability-context", () => ({
  capabilityContext: () => ({}),
}));

vi.mock("@v2/capabilities", () => ({
  invoke: () =>
    Promise.resolve({
      ok: true,
      budget: {
        allowed: true,
        limit: 60,
        used: 0,
        reserved: 0,
        remaining: 60,
        grant: 5,
        planId: "free",
        periodEnd: "2027-01-01T00:00:00.000Z",
        upgrade: null,
      },
    }),
  runBudgetRead: {},
  exhaustionMessage: () => "exhausted",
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

describe("agent area happy paths", () => {
  it("covers thread, queue, threads, runs, budget, approvals", async () => {
    expect((await call("GET", "/thread?threadId=t1")).status).toBe(200);
    expect(
      (await call("POST", "/turns", { threadId: "t1", messageId: "m1", text: "hi" })).status,
    ).toBe(200);
    expect((await call("GET", "/queue?threadId=t1")).status).toBe(200);
    const qRes = await call("POST", "/queue", { threadId: "t1", action: "add", text: "q" });
    expect(qRes.status).toBe(200);
    expect(
      (await call("POST", "/queue", { threadId: "t1", action: "edit", itemId: "q1", text: "e" }))
        .status,
    ).toBe(200);
    expect(
      (await call("POST", "/queue", { threadId: "t1", action: "remove", itemId: "q1" })).status,
    ).toBe(200);
    expect(
      (await call("POST", "/queue", { threadId: "t1", action: "reorder", ids: ["q1"] })).status,
    ).toBe(200);
    expect(
      (await call("POST", "/queue", { threadId: "t1", action: "send-now", itemId: "q1" })).status,
    ).toBe(200);
    expect((await call("POST", "/queue", { threadId: "t1", action: "resume" })).status).toBe(200);
    expect((await call("POST", "/queue", { threadId: "t1", action: "pause" })).status).toBe(200);
    expect((await call("GET", "/threads")).status).toBe(200);
    expect((await call("POST", "/threads", {})).status).toBe(200);
    expect(
      (await call("POST", "/threads", { branchFrom: { threadId: "t1", messageId: "m1" } })).status,
    ).toBe(200);
    expect((await call("PATCH", "/threads/t1", { action: "rename", title: "x" })).status).toBe(200);
    expect((await call("PATCH", "/threads/t1", { action: "archive" })).status).toBe(200);
    expect((await call("PATCH", "/threads/t1", { action: "restore" })).status).toBe(200);
    expect((await call("DELETE", "/threads/t1")).status).toBe(200);
    expect((await call("POST", "/runs/r1/stop")).status).toBe(200);
    expect((await call("GET", "/budget")).status).toBe(200);
    expect(
      (
        await call("POST", "/approvals/decision", {
          runId: "r1",
          toolCallId: "c1",
          decision: "approve",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call("POST", "/approvals/decision", {
          runId: "r1",
          toolCallId: "c1",
          decision: "revise",
          note: "fix",
        })
      ).status,
    ).toBe(200);
  });

  it("covers queue default action and invalid body", async () => {
    expect((await call("POST", "/queue", { threadId: "t1", action: "nope" })).status).toBe(400);
    expect((await call("POST", "/queue", { threadId: "t1" })).status).toBe(400);
    expect((await call("POST", "/turns", {})).status).toBe(400);

    expect((await call("PATCH", "/threads/t1", { action: "nope" })).status).toBe(400);
  });
});
