import { mintRoomToken } from "@v2/contracts";

import { resolveCanvasService } from "@/src/server/canvas-service";
import { getDependencies } from "@/src/server/dependencies";
import { requireActor } from "@/src/server/identity/actor";
import { loadWorkspaceView } from "@/src/server/workspace-view";

/**
 * One connection attempt a browser is about to make. The workspace, the
 * account and the read-only decision come from the session and the read
 * capability, never from the request, and the token lives for a minute: a
 * reconnect asks again, so a stale token never travels and archiving revokes
 * the live session.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string }> },
): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to open this canvas." }, { status: 401 });
  }

  const { workspaceId } = await params;

  const canvasService = resolveCanvasService();
  if (canvasService === null) {
    return Response.json({ error: "The canvas service is not configured." }, { status: 503 });
  }

  const view = await loadWorkspaceView(workspaceId, session.actor, getDependencies());
  if (view.state === "refused") {
    const status = view.code === "not-found" ? 404 : 403;
    return Response.json({ error: view.message }, { status });
  }

  const token = mintRoomToken({
    audience: "canvas",
    userId: session.actor.userId,
    roomId: workspaceId,
    accountId: session.actor.accountId,
    permission: view.readOnly ? "read" : "write",
    readOnly: view.readOnly,
    secret: canvasService.secret,
  });

  return Response.json(
    { url: canvasService.wsUrl, token, readOnly: view.readOnly },
    { headers: { "cache-control": "no-store" } },
  );
}
