import { Hono } from "hono";

import { NO_STORE } from "./respond";

export function healthApp() {
  return new Hono({ strict: true }).get("/", (c) =>
    c.json(
      {
        status: "ok",
        service: "agent",
        uptimeSeconds: Math.round(process.uptime()),
      },
      200,
      NO_STORE,
    ),
  );
}
