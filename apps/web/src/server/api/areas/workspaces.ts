import type { CanvasAppType } from "@v2/collab/app-type";
import { IDEMPOTENCY_KEY_PATTERN, isRecord, mintRoomToken, roomPermissionFor } from "@v2/contracts";
import { createApp, refusalHttp } from "@v2/http/app";
import { createClient } from "@v2/http/client";
import type { ContentfulStatusCode } from "hono/utils/http-status";

import { jsonBody } from "../body";

import { resolveCanvasService } from "@/src/server/canvas-service";
import { requireActor } from "@/src/server/identity/actor";
import { loadWorkspaceView } from "@/src/server/workspace-view";

const NO_STORE = { "cache-control": "no-store" } as const;

type AckBody = { actionId: string; revision: number };

export function workspacesApp() {
  return createApp()
    .get("/:workspaceId/canvas/token", async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to open this canvas." }, 401, NO_STORE);
      }

      const workspaceId = c.req.param("workspaceId");
      const request = c.req.raw;

      const canvasService = resolveCanvasService();
      if (canvasService === null) {
        return c.json({ error: "The canvas service is not configured." }, 503, NO_STORE);
      }

      const view = await loadWorkspaceView(workspaceId, session, request.headers);
      if (view.state === "refused") {
        const reply = refusalHttp({ code: view.code, error: view.message });
        return c.json(reply.body, reply.status, NO_STORE);
      }

      const permission = view.readOnly ? "read" : roomPermissionFor(view.permission ?? "edit");
      const token = mintRoomToken({
        audience: "canvas",
        userId: session.actor.userId,
        roomId: workspaceId,
        organizationId: session.actor.organizationId,
        permission,
        readOnly: view.readOnly,
        secret: canvasService.secret,
      });

      return c.json(
        { url: canvasService.wsUrl, token, readOnly: view.readOnly },
        { headers: { "cache-control": "no-store" } },
      );
    })
    .post("/:workspaceId/canvas/ack", jsonBody<AckBody>(), async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to confirm this canvas action." }, 401, NO_STORE);
      }

      const workspaceId = c.req.param("workspaceId");
      const request = c.req.raw;

      let body: unknown;
      try {
        body = await request.json();
      } catch {
        body = null;
      }

      if (
        !isRecord(body) ||
        typeof body.actionId !== "string" ||
        !IDEMPOTENCY_KEY_PATTERN.test(body.actionId) ||
        typeof body.revision !== "number" ||
        !Number.isInteger(body.revision)
      ) {
        return c.json({ error: "An ack needs an action id and a revision." }, 400, NO_STORE);
      }

      const canvas = resolveCanvasService();
      if (canvas === null) {
        return c.json({ error: "The canvas service is not configured." }, 503, NO_STORE);
      }

      const view = await loadWorkspaceView(workspaceId, session, request.headers);
      if (view.state === "refused") {
        const reply = refusalHttp({ code: view.code, error: view.message });
        return c.json(reply.body, reply.status, NO_STORE);
      }

      const client = createClient<CanvasAppType>(canvas.httpUrl, {
        bearer: canvas.secret,
        fetch,
      });

      const ackClient = client as {
        ack: Record<
          string,
          { $post: (args: { param: { roomId: string }; json?: unknown }) => Promise<Response> }
        >;
      };

      const ackEndpoint = ackClient.ack[":roomId"];
      const upstream =
        ackEndpoint === undefined
          ? null
          : await ackEndpoint
              .$post({
                param: { roomId: workspaceId },
                json: { actionId: body.actionId, revision: body.revision },
              })
              .catch(() => null);

      if (upstream === null) {
        return c.json({ error: "The canvas service is not answering." }, 502, NO_STORE);
      }

      const payload: unknown = await upstream.json().catch(() => ({}));
      return c.json(payload, upstream.status as ContentfulStatusCode, NO_STORE);
    });
}
