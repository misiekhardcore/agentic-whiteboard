import { describe, expect, it } from "vitest";

import { call, withServer } from "./test-support/agent-server";

describe("the agent service", () => {
  it("answers its health check", async () => {
    const response = await withServer((url) => call(`${url}/health`));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ status: "ok", service: "agent" });
  });

  it("has no other surface", async () => {
    const response = await withServer((url) => call(`${url}/`));

    expect(response.status).toBe(404);
  });
});
