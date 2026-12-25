import { docSave, invoke } from "@v2/capabilities";
import { createApp, refusalHttp } from "@v2/http/app";

import { capabilityContext } from "@/src/server/capability-context";
import { resolveDocService } from "@/src/server/doc-service";
import { loadDocSession } from "@/src/server/doc-session";
import { requireActor } from "@/src/server/identity/actor";

const NO_STORE = { "cache-control": "no-store" } as const;

export function docApp() {
  return createApp()
    .get("/:workspaceId/token", async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to open this document." }, 401, NO_STORE);
      }

      const workspaceId = c.req.param("workspaceId");
      const request = c.req.raw;

      const docSession = await loadDocSession({
        workspaceId,
        session,
        headers: request.headers,
        service: resolveDocService(),
      });

      if (docSession.state === "unavailable") {
        return c.json({ error: docSession.message }, 503, NO_STORE);
      }

      if (docSession.state === "refused") {
        const reply = refusalHttp({ code: docSession.code, error: docSession.message });
        return c.json(reply.body, reply.status, NO_STORE);
      }

      return c.json(docSession.connection, { headers: { "cache-control": "no-store" } });
    })
    .post("/:workspaceId/save", async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to save this document." }, 401, NO_STORE);
      }

      const workspaceId = c.req.param("workspaceId");
      const request = c.req.raw;

      const result = await invoke(docSave, capabilityContext(session, request.headers), {
        workspaceId,
      });

      if (!result.ok) {
        const reply = refusalHttp(result);
        return c.json(reply.body, reply.status, NO_STORE);
      }

      return c.json({ ok: true, revision: result.revision }, 200, NO_STORE);
    });
}
