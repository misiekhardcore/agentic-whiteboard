import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readAgentHealth } from "./agent-health";

const respondingFetch = (status: number, body: unknown) => () => {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    }),
  );
};

describe("readAgentHealth", () => {
  beforeEach(() => {
    process.env.AGENT_SERVICE_SECRET = "test-channel-secret";
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("sends the channel credential the agent requires", async () => {
    let authorization: string | null = null;

    await readAgentHealth({
      url: "http://agent.test",
      fetchImpl: (_url, init) => {
        authorization = new Headers(init.headers).get("authorization");
        return Promise.resolve(
          new Response(JSON.stringify({ status: "ok", service: "agent" }), { status: 200 }),
        );
      },
    });

    expect(authorization).toBe("Bearer test-channel-secret");
  });

  it("ignores a blank agent address and calls the default one", async () => {
    vi.stubEnv("AGENT_URL", "   ");
    let called: string | null = null;

    await readAgentHealth({
      fetchImpl: (url) => {
        called = url;
        return Promise.resolve(new Response(JSON.stringify({ service: "agent" }), { status: 200 }));
      },
    });

    expect(called).toBe("http://127.0.0.1:3002/health");
  });

  it("follows the agent address default the chat calls use", async () => {
    vi.stubEnv("AGENT_URL", "");
    vi.stubEnv("AGENT_URL_DEFAULT", "http://agent.internal:9999/");
    let called: string | null = null;

    await readAgentHealth({
      fetchImpl: (url) => {
        called = url;
        return Promise.resolve(new Response(JSON.stringify({ service: "agent" }), { status: 200 }));
      },
    });

    expect(called).toBe("http://agent.internal:9999/health");
  });

  it("does not double the slash of an address that ends with one", async () => {
    let called: string | null = null;

    await readAgentHealth({
      url: "http://agent.test/",
      fetchImpl: (url) => {
        called = url;
        return Promise.resolve(new Response(JSON.stringify({ service: "agent" }), { status: 200 }));
      },
    });

    expect(called).toBe("http://agent.test/health");
  });

  it("reports the agent as up when its health endpoint answers", async () => {
    const health = await readAgentHealth({
      url: "http://agent.test",
      fetchImpl: respondingFetch(200, { status: "ok", service: "agent" }),
    });

    expect(health).toEqual({ status: "up", service: "agent" });
  });

  it("reports the agent as down when the endpoint fails", async () => {
    const health = await readAgentHealth({
      url: "http://agent.test",
      fetchImpl: respondingFetch(503, { status: "unavailable" }),
    });

    expect(health.status).toBe("down");
  });

  it("reports the agent as down when it cannot be reached", async () => {
    const health = await readAgentHealth({
      url: "http://agent.test",
      fetchImpl: () => Promise.reject(new Error("connection refused")),
    });

    expect(health).toEqual({ status: "down", detail: "unreachable" });
  });
});
