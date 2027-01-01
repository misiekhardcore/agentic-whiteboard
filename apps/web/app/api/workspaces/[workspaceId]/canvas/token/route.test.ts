import { verifyRoomToken } from "@v2/contracts";
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted<{
  session: unknown;
  service: { wsUrl: string; httpUrl: string; secret: string } | null;
  view: unknown;
}>(() => ({
  session: null,
  service: null,
  view: { state: "ready", title: "w", revision: "r", permission: "edit", archived: false },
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

import { GET } from "./route";

const ada = {
  actor: { memberId: "m1", type: "user", userId: "user-ada", organizationId: "user-ada" },
  person: { name: "Ada", email: "ada@example.com", emailVerified: true },
  organization: { id: "user-ada", name: "Ada", personal: true },
  role: null,
};

describe("canvas token route", () => {
  it("answers 401 when signed out", async () => {
    state.session = null;
    const res = await GET(new Request("http://app.test/api/workspaces/w1/canvas/token"));
    expect(res.status).toBe(401);
  });

  it("answers 503 when canvas service is not configured", async () => {
    state.session = ada;
    state.service = null;
    const res = await GET(new Request("http://app.test/api/workspaces/w1/canvas/token"));
    expect(res.status).toBe(503);
  });

  it("answers refusal status when workspace view is refused", async () => {
    state.session = ada;
    state.service = { wsUrl: "ws://x", httpUrl: "http://x", secret: "s" };
    state.view = { state: "refused", code: "not-found", message: "nope" };
    const res = await GET(new Request("http://app.test/api/workspaces/w1/canvas/token"));
    expect(res.status).toBe(404);
  });

  it("mints a read-only token for a read-only workspace", async () => {
    state.session = ada;
    state.service = { wsUrl: "ws://x", httpUrl: "http://x", secret: "s" };
    state.view = { state: "ready", title: "w", revision: "r", permission: "view", archived: false };
    const res = await GET(new Request("http://app.test/api/workspaces/w1/canvas/token"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { url: string; token: string; readOnly: boolean };
    expect(body.url).toBe("ws://x");
    expect(body.readOnly).toBe(true);
    expect(verifyRoomToken({ token: body.token, audience: "canvas", secret: "s" })).toMatchObject({
      roomId: "w1",
      permission: "read",
    });
  });

  it("mints a write token for a writable workspace", async () => {
    state.session = ada;
    state.service = { wsUrl: "ws://x", httpUrl: "http://x", secret: "s" };
    state.view = { state: "ready", title: "w", revision: "r", permission: "edit", archived: false };
    const res = await GET(new Request("http://app.test/api/workspaces/w1/canvas/token"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string; readOnly: boolean };
    expect(body.readOnly).toBe(false);
    expect(verifyRoomToken({ token: body.token, audience: "canvas", secret: "s" })).toMatchObject({
      roomId: "w1",
      permission: "write",
    });
  });
});
