import { createApp } from "@v2/http/app";

import { agentApp } from "@/src/server/api/areas/agent";
import { billingApp } from "@/src/server/api/areas/billing";
import { docApp } from "@/src/server/api/areas/doc";
import { mediaApp } from "@/src/server/api/areas/media";
import { realtimeApp } from "@/src/server/api/areas/realtime";
import { workspacesApp } from "@/src/server/api/areas/workspaces";
import { auth } from "@/src/server/identity/auth";

const app = createApp()
  .basePath("/api")
  .route("/agent", agentApp())
  .route("/billing", billingApp())
  .route("/doc", docApp())
  .route("/media", mediaApp())
  .route("/realtime", realtimeApp())
  .route("/workspaces", workspacesApp());

app.on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw));

export { app };
