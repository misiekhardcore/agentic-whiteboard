import { afterEach, describe, expect, it, vi } from "vitest";

import { apiClient, apiOutcome } from "./client";

type Seen = { url: string; init: RequestInit | undefined };

function requestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function stubFetch(response: () => Promise<Response> | Response): Seen[] {
  const seen: Seen[] = [];
  vi.stubGlobal("fetch", (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    seen.push({ url: requestUrl(input), init });
    return Promise.resolve(response());
  });
  return seen;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the browser api client", () => {
  it("calls a typed web route under /api with browser credentials", async () => {
    const seen = stubFetch(() =>
      Response.json({
        budget: {
          limit: 10,
          used: 0,
          reserved: 0,
          remaining: 10,
          grant: 5,
          allowed: true,
          periodEnd: null,
          planId: "free",
          upgrade: null,
        },
        message: null,
      }),
    );

    const response = await apiClient().api.agent.budget.$get();
    const body = await response.json();

    expect(response.status).toBe(200);
    if (!("message" in body)) throw new Error("expected a budget payload");
    expect(body.message).toBeNull();
    expect(seen[0]?.url).toBe("/api/agent/budget");
    expect(seen[0]?.init?.credentials).toBe("include");
  });

  it("sends the workspace id in a typed path parameter", async () => {
    const seen = stubFetch(() => Response.json({ ok: true, revision: "rev-1" }));

    await apiOutcome(
      () =>
        apiClient().api.doc[":workspaceId"].save.$post({
          param: { workspaceId: encodeURIComponent("ws 1") },
        }),
      (body) => (body instanceof Object ? { body } : null),
      "The save was refused.",
    );

    expect(seen[0]?.url).toBe("/api/doc/ws%201/save");
    expect(seen[0]?.init?.method).toBe("POST");
  });
});

describe("apiOutcome", () => {
  it("returns the payload on an ok response", async () => {
    const outcome = await apiOutcome(
      () => Promise.resolve(Response.json({ id: "media-1" }, { status: 201 })),
      (body) =>
        typeof body === "object" && body !== null && "id" in body && typeof body.id === "string"
          ? { id: body.id }
          : null,
      "The upload failed.",
    );

    expect(outcome).toEqual({ ok: true, id: "media-1" });
  });

  it("returns the shared refusal outcome for an error response", async () => {
    const outcome = await apiOutcome(
      () =>
        Promise.resolve(
          Response.json(
            { code: "not-found", error: "That chat could not be found." },
            { status: 404 },
          ),
        ),
      () => null,
      "The chat could not be read.",
    );

    expect(outcome).toEqual({
      ok: false,
      status: 404,
      code: "not-found",
      error: "That chat could not be found.",
    });
  });

  it("uses the fallback when an error response names no sentence", async () => {
    const outcome = await apiOutcome(
      () => Promise.resolve(Response.json({}, { status: 500 })),
      () => null,
      "The chat could not be read.",
    );

    expect(outcome).toEqual({ ok: false, status: 500, error: "The chat could not be read." });
  });

  it("returns a refusal when the request cannot reach the server", async () => {
    const outcome = await apiOutcome(
      () => Promise.reject(new TypeError("offline")),
      () => null,
      "The chat could not be read.",
    );

    expect(outcome).toEqual({ ok: false, status: 0, error: "The chat could not be read." });
  });

  it("returns a refusal when the server payload has the wrong shape", async () => {
    const outcome = await apiOutcome(
      () => Promise.resolve(Response.json({}, { status: 200 })),
      () => null,
      "The chat could not be read.",
    );

    expect(outcome).toEqual({ ok: false, status: 200, error: "The chat could not be read." });
  });
});
