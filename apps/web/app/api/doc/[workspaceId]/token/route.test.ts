import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted<{ session: unknown; service: unknown; docSession: unknown }>(() => ({
  session: null,
  service: { wsUrl: "ws://doc", httpUrl: "http://doc", secret: "s" },
  docSession: {
    state: "ready",
    connection: { url: "ws://doc", token: "t", documentName: "d", readOnly: false, expiresAt: 1 },
  },
}));

vi.mock("@/src/server/identity/actor", () => ({
  requireActor: () => Promise.resolve(state.session),
}));

vi.mock("@/src/server/doc-service", () => ({
  resolveDocService: () => state.service,
}));

vi.mock("@/src/server/doc-session", () => ({
  loadDocSession: () => Promise.resolve(state.docSession),
}));

import { GET } from "./route";

const ada = {
  actor: { memberId: "m1", type: "user", userId: "user-ada", organizationId: "user-ada" },
  person: { name: "Ada", email: "ada@example.com", emailVerified: true },
  organization: { id: "user-ada", name: "Ada", personal: true },
  role: null,
};

describe("doc token route", () => {
  it("answers 401 when signed out", async () => {
    state.session = null;
    const res = await GET(new Request("http://app.test/api/doc/ws-a/token"));
    expect(res.status).toBe(401);
  });

  it("answers 503 when doc service is unavailable", async () => {
    state.session = ada;
    state.docSession = { state: "unavailable", message: "down" };
    const res = await GET(new Request("http://app.test/api/doc/ws-a/token"));
    expect(res.status).toBe(503);
  });

  it("answers refusal status when refused", async () => {
    state.session = ada;
    state.docSession = { state: "refused", code: "not-found", message: "nope" };
    const res = await GET(new Request("http://app.test/api/doc/ws-a/token"));
    expect(res.status).toBe(404);
  });

  it("returns connection when ready", async () => {
    state.session = ada;
    state.docSession = {
      state: "ready",
      connection: { url: "ws://doc", token: "t", documentName: "d", readOnly: false, expiresAt: 1 },
    };
    const res = await GET(new Request("http://app.test/api/doc/ws-a/token"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { documentName: string };
    expect(body.documentName).toBe("d");
  });
});
