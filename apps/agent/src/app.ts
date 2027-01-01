import { createApp, serviceAuth } from "@v2/http/app";

import { approvalsApp } from "./routes/approvals";
import { healthApp } from "./routes/health";
import { runsApp } from "./routes/runs";
import { threadsApp } from "./routes/threads";
import { turnsApp } from "./routes/turns";
import { createAgentService, serviceSecret, type AgentServerOptions } from "./service/context";

export function createAgentApp(options: AgentServerOptions = {}) {
  const service = createAgentService(options);

  return createApp()
    .use("*", serviceAuth({ secret: () => serviceSecret(options) }))
    .route("/health", healthApp())
    .route("/turns", turnsApp(service))
    .route("/threads", threadsApp(service))
    .route("/runs", runsApp(service))
    .route("/approvals", approvalsApp(service));
}

export const app = createAgentApp();
