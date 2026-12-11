import { beforeEach, describe, expect, it } from "vitest";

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
