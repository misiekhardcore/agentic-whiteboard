import { Hono } from "hono";

import { auth } from "@/lib/identity/better-auth";
import { agent } from "@/src/server/api/areas/agent";
import { billing } from "@/src/server/api/areas/billing";
import { canvas } from "@/src/server/api/areas/canvas";
import { doc } from "@/src/server/api/areas/doc";
import { media } from "@/src/server/api/areas/media";
import { realtime } from "@/src/server/api/areas/realtime";
import { workspaces } from "@/src/server/api/areas/workspaces";

const app = new Hono()
  .basePath("/api")
  .route("/agent", agent)
  .route("/billing", billing)
  .route("/canvas", canvas)
  .route("/doc", doc)
  .route("/media", media)
  .route("/realtime", realtime)
  .route("/workspaces", workspaces);

app.on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw));

export { app };
