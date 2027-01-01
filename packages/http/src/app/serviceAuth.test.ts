import { describe, expect, it } from "vitest";

import { createApp } from "./createApp";
import { serviceAuth } from "./serviceAuth";

const secret = "test-service-secret";

function protectedApp(configuredSecret: string = secret) {
  return createApp()
    .use("*", serviceAuth({ secret: configuredSecret }))
    .get("/", (c) => c.json({ ok: true }));
}

describe("service auth middleware", () => {
  it("lets a request with the shared bearer secret reach the route", async () => {
    const response = await protectedApp().request("/", {
      headers: { authorization: `Bearer ${secret}` },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("refuses a missing or different bearer secret", async () => {
    for (const headers of [
      {},
      { authorization: "Bearer another-secret" },
      { authorization: secret },
    ]) {
      const response = await protectedApp().request("/", { headers });

      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ error: "Unauthorized." });
    }
  });

  it("reads a lazy secret when a request arrives", async () => {
    let reads = 0;
    const app = createApp()
      .use(
        "*",
        serviceAuth({
          secret: () => {
            reads += 1;
            return secret;
          },
        }),
      )
      .get("/", (c) => c.json({ ok: true }));

    expect(reads).toBe(0);
    const response = await app.request("/", {
      headers: { authorization: `Bearer ${secret}` },
    });

    expect(response.status).toBe(200);
    expect(reads).toBe(1);
  });

  it("refuses every caller when the service holds no secret", async () => {
    const response = await protectedApp("").request("/", {
      headers: { authorization: "Bearer anything" },
    });

    expect(response.status).toBe(401);
  });
});
