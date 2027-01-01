import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";

const NO_STORE = { "cache-control": "no-store" } as const;

export function createApp() {
  return new Hono({ strict: true })
    .onError((error, c) => {
      if (error instanceof HTTPException) {
        return c.json({ error: error.message }, error.status, NO_STORE);
      }

      console.error("[http] request failed", error);
      return c.json({ error: "The server failed." }, 500, NO_STORE);
    })
    .notFound((c) => c.json({ error: "Not found" }, 404, NO_STORE))
    .use("*", async (c, next) => {
      await next();
      c.header("cache-control", "no-store");
    });
}
