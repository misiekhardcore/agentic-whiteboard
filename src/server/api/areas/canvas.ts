import { Hono } from "hono";

import { resolveCanvasConfig } from "@/lib/canvas/config";
import {
  type CanvasSnapshotLoad,
  type CanvasSnapshotRefused,
  type CanvasSnapshotSaved,
  canvasSnapshotWriteSchema,
} from "@/lib/canvas/contracts";
import { authorizeCanvasServiceRequest } from "@/lib/canvas/credential/authorizeCanvasServiceRequest";
import { canvasConnectionUri } from "@/lib/canvas/room";
import { probeCanvasService } from "@/lib/canvas/service";
import { mintCanvasToken } from "@/lib/canvas/tokens";
import { getSessionAccount } from "@/lib/identity/account";
import { getWorkspaceForUser, workspaceWriteDecision } from "@/lib/workspace/access";
import { readCanvasSnapshot, saveCanvasSnapshot } from "@/lib/workspace/surfaces";

function authorizeService(request: Request): Response | null {
  const config = resolveCanvasConfig();
  if (!config) {
    return Response.json(
      { error: "The canvas service is not configured for this deployment." },
      { status: 503 },
    );
  }

  if (
    !authorizeCanvasServiceRequest({
      authorization: request.headers.get("authorization"),
      secret: config.serviceSecret,
    })
  ) {
    return Response.json({ error: "That call is not from the canvas service." }, { status: 401 });
  }

  return null;
}

const canvas = new Hono()
  .get("/:workspaceId/token", async (c) => {
    const workspaceId = c.req.param("workspaceId");

    const account = await getSessionAccount();
    if (!account) {
      return c.json({ error: "Sign in to open this canvas." }, 401);
    }

    const access = await getWorkspaceForUser(workspaceId, account.session.user.id);
    if (!access) {
      return c.json({ error: "That workspace could not be found." }, 404);
    }

    const config = resolveCanvasConfig();
    if (!config || !(await probeCanvasService({ httpOrigin: config.httpOrigin }))) {
      return c.json({ error: "The canvas service is not running for this deployment." }, 503);
    }

    const { permission, readOnly } = workspaceWriteDecision(access);

    const token = mintCanvasToken({
      userId: account.session.user.id,
      workspaceId: access.workspace.id,
      permission,
      readOnly,
      secret: config.serviceSecret,
    });

    return c.json(
      {
        uri: canvasConnectionUri({
          serviceUrl: config.serviceUrl,
          workspaceId: access.workspace.id,
          token,
        }),
      },
      200,
      { "cache-control": "no-store" },
    );
  })
  .get("/:workspaceId/snapshot", async (c) => {
    const workspaceId = c.req.param("workspaceId");

    const unauthorized = authorizeService(c.req.raw);
    if (unauthorized) return unauthorized;

    const stored = await readCanvasSnapshot(workspaceId);
    if (!stored) {
      return c.json({ error: "That workspace has no canvas." }, 404);
    }

    const body: CanvasSnapshotLoad = stored;

    return c.json(body, 200, { "cache-control": "no-store" });
  })
  .put("/:workspaceId/snapshot", async (c) => {
    const workspaceId = c.req.param("workspaceId");

    const unauthorized = authorizeService(c.req.raw);
    if (unauthorized) return unauthorized;

    const payload: unknown = await c.req.json().catch(() => null);
    const parsed = canvasSnapshotWriteSchema.safeParse(payload);
    if (!parsed.success) {
      return c.json({ error: "That is not a canvas snapshot." }, 400);
    }

    const result = await saveCanvasSnapshot({
      workspaceId,
      expectedRevision: parsed.data.revision,
      snapshot: parsed.data.snapshot,
    });

    if (result.ok) {
      const saved: CanvasSnapshotSaved = { revision: result.revision };
      return c.json(saved, 200, { "cache-control": "no-store" });
    }

    if (result.currentRevision === null) {
      return c.json({ error: "That workspace has no canvas." }, 404);
    }

    const refused: CanvasSnapshotRefused = { currentRevision: result.currentRevision };
    return c.json(refused, 409, { "cache-control": "no-store" });
  });

export { canvas };
