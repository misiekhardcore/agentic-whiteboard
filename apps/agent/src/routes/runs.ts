import { Hono } from "hono";

import type { AgentService } from "../service/context";

import { NO_STORE } from "./respond";

export function runsApp(service: AgentService) {
  return new Hono({ strict: true }).post("/:runId/stop", async (c) => {
    const deps = service.dependencies();
    const run = await deps.store.getRun(c.req.param("runId"));

    if (run === null) {
      return c.json({ error: "That run could not be found." }, 404, NO_STORE);
    }

    if (run.status !== "running") {
      return c.json({ status: run.status }, 200, NO_STORE);
    }

    await deps.store.finishRun({
      runId: run.id,
      status: "stopped",
      reason: "stopped-by-person",
      now: deps.now(),
    });

    return c.json({ status: "stopped" }, 200, NO_STORE);
  });
}
