import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";

import { readAppConfig } from "@/src/server/config/appConfig";
import { requireActor } from "@/src/server/identity/actor";
import { realtimeTokenFor } from "@/src/server/realtime/token";

export function realtimeApp() {
  const app = new Hono({ strict: true });

  app.get("/token", async (c) => {
    const session = await requireActor();
    const config = readAppConfig();

    const result = realtimeTokenFor({
      session:
        session === null
          ? null
          : { userId: session.actor.userId, organizationId: session.actor.organizationId },
      config: {
        url: config.supabase.browserUrl,
        key: config.supabase.browserKey,
        privateJwk: config.supabase.jwtPrivateKey,
      },
    });

    const headers = { "cache-control": "no-store" };

    if (result.body === null) {
      return new Response(null, { status: result.status, headers });
    }

    return c.json(result.body, result.status as ContentfulStatusCode, headers);
  });

  return app;
}
