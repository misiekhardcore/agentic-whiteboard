import { authorizeServiceRequest } from "@v2/http";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";

import { approvalsApp } from "./routes/approvals";
import { healthApp } from "./routes/health";
import { NO_STORE } from "./routes/respond";
import { runsApp } from "./routes/runs";
import { threadsApp } from "./routes/threads";
import { turnsApp } from "./routes/turns";
import { createAgentService, serviceSecret, type AgentServerOptions } from "./service/context";

export function createAgentApp(options: AgentServerOptions = {}) {
  const service = createAgentService(options);

  return new Hono({ strict: true })
    .onError((error, c) => {
      if (error instanceof HTTPException) {
        return c.json({ error: error.message }, error.status, NO_STORE);
      }

      console.error("[agent] request failed", error);
      return c.json({ error: "The agent service failed." }, 500, NO_STORE);
    })
    .notFound((c) => c.json({ error: "Not found" }, 404, NO_STORE))
    .use("*", async (c, next) => {
      if (
        !authorizeServiceRequest({
          authorization: c.req.header("authorization") ?? null,
          secret: serviceSecret(options),
        })
      ) {
        return c.json({ error: "Unauthorized." }, 401, NO_STORE);
      }

      await next();
    })
    .route("/health", healthApp())
    .route("/turns", turnsApp(service))
    .route("/threads", threadsApp(service))
    .route("/runs", runsApp(service))
    .route("/approvals", approvalsApp(service));
}

export const app = createAgentApp();
