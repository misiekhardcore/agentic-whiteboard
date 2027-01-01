import { HTTPException } from "hono/http-exception";
import { describe, expect, it, vi } from "vitest";

import { createApp } from "./createApp";

describe("the shared Hono app", () => {
  it("marks a successful response no-store", async () => {
    const response = await createApp()
      .get("/ok", (c) => c.json({ ok: true }))
      .request("/ok");

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: true });
  });

  it("answers an unknown route with the shared error shape", async () => {
    const response = await createApp().request("/missing");

    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "Not found" });
  });

  it("answers an HTTP exception with its status and sentence", async () => {
    const app = createApp().get("/conflict", () => {
      throw new HTTPException(409, { message: "That already changed." });
    });

    const response = await app.request("/conflict");

    expect(response.status).toBe(409);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "That already changed." });
  });

  it("hides an unexpected failure behind the shared error shape", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const app = createApp().get("/boom", () => {
        throw new Error("secret provider detail");
      });

      const response = await app.request("/boom");

      expect(response.status).toBe(500);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ error: "The server failed." });
      expect(consoleError).toHaveBeenCalledWith("[http] request failed", expect.any(Error));
    } finally {
      consoleError.mockRestore();
    }
  });
});
