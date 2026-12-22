import { Hono } from "hono";

import type { AgentService } from "../service/context";
import { stopRun } from "../service/stop";

import { NO_STORE } from "./respond";

export function runsApp(service: AgentService) {
  return new Hono({ strict: true }).post("/:runId/stop", async (c) => {
    const result = await stopRun(service, c.req.param("runId"));

    if (result.kind === "missing") {
      return c.json({ error: "That run could not be found." }, 404, NO_STORE);
    }

    if (result.kind === "stopped") {
      return c.json({ status: "stopped" }, 200, NO_STORE);
    }

    return c.json({ status: result.status }, 200, NO_STORE);
  });
}
