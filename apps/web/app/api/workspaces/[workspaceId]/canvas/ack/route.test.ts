import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted<{
  session: unknown;
  service: { wsUrl: string; httpUrl: string; secret: string } | null;
  view: unknown;
  upstream: Response | null;
  threw: boolean;
}>(() => ({
  session: null,
  service: null,
  view: { state: "ready", title: "w", revision: "r", permission: "edit", archived: false },
  upstream: null,
  threw: false,
}));

vi.mock("@/src/server/identity/actor", () => ({
  requireActor: () => Promise.resolve(state.session),
}));

vi.mock("@/src/server/canvas-service", () => ({
  resolveCanvasService: () => state.service,
}));

vi.mock("@/src/server/workspace-view", () => ({
  loadWorkspaceView: () => Promise.resolve(state.view),
}));

vi.mock("@v2/http/client", () => ({
  createClient: () => ({
    ack: {
      ":roomId": {
        $post: () =>
          state.threw ? Promise.reject(new Error("boom")) : Promise.resolve(state.upstream),
      },
    },
  }),
}));

import { POST } from "./route";

const ada = {
  actor: { memberId: "m1", type: "user", userId: "user-ada", organizationId: "user-ada" },
  person: { name: "Ada", email: "ada@example.com", emailVerified: true },
  organization: { id: "user-ada", name: "Ada", personal: true },
  role: null,
};

function post(body: unknown): Request {
  return new Request("http://app.test/api/workspaces/w1/canvas/ack", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("canvas ack route", () => {
  it("answers 401 when signed out", async () => {
    state.session = null;
    const res = await POST(post({ actionId: "a-1", revision: 1 }));
    expect(res.status).toBe(401);
  });

  it("answers 400 for a malformed body", async () => {
    state.session = ada;
    const res = await POST(post({}));
    expect(res.status).toBe(400);
  });

  it("answers 400 for an invalid action id", async () => {
    state.session = ada;
    const res = await POST(post({ actionId: "bad!", revision: 1 }));
    expect(res.status).toBe(400);
  });

  it("answers 400 for a non-integer revision", async () => {
    state.session = ada;
    const res = await POST(post({ actionId: "a-1", revision: 1.5 }));
    expect(res.status).toBe(400);
  });

  it("answers 400 for a non-numeric revision", async () => {
    state.session = ada;
    const res = await POST(post({ actionId: "a-1", revision: "x" }));
    expect(res.status).toBe(400);
  });

  it("answers 503 when canvas service is not configured", async () => {
    state.session = ada;
    state.service = null;
    const res = await POST(post({ actionId: "a-1", revision: 1 }));
    expect(res.status).toBe(503);
  });

  it("answers refusal status when workspace view is refused", async () => {
    state.session = ada;
    state.service = { wsUrl: "ws://x", httpUrl: "http://x", secret: "s" };
    state.view = { state: "refused", code: "not-found", message: "nope" };
    const res = await POST(post({ actionId: "a-1", revision: 1 }));
    expect(res.status).toBe(404);
  });

  it("answers 502 when the upstream canvas service is unreachable", async () => {
    state.session = ada;
    state.service = { wsUrl: "ws://x", httpUrl: "http://x", secret: "s" };
    state.view = { state: "ready", title: "w", revision: "r", permission: "edit", archived: false };
    state.threw = true;
    state.upstream = null;
    const res = await POST(post({ actionId: "a-1", revision: 1 }));
    expect(res.status).toBe(502);
    state.threw = false;
  });

  it("answers 502 when upstream is null", async () => {
    state.session = ada;
    state.service = { wsUrl: "ws://x", httpUrl: "http://x", secret: "s" };
    state.view = { state: "ready", title: "w", revision: "r", permission: "edit", archived: false };
    state.threw = false;
    state.upstream = null;
    const res = await POST(post({ actionId: "a-1", revision: 1 }));
    expect(res.status).toBe(502);
  });

  it("forwards the upstream status and payload on success", async () => {
    state.session = ada;
    state.service = { wsUrl: "ws://x", httpUrl: "http://x", secret: "s" };
    state.view = { state: "ready", title: "w", revision: "r", permission: "edit", archived: false };
    state.threw = false;
    state.upstream = new Response(JSON.stringify({ ok: true }), { status: 200 });
    const res = await POST(post({ actionId: "a-1", revision: 1 }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as unknown;
    expect(body).toEqual({ ok: true });
  });

  it("handles a body that is not json", async () => {
    state.session = ada;
    state.service = { wsUrl: "ws://x", httpUrl: "http://x", secret: "s" };
    state.view = { state: "ready", title: "w", revision: "r", permission: "edit", archived: false };
    const req = new Request("http://app.test/api/workspaces/w1/canvas/ack", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "not json",
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });
});
