import { mintRoomToken } from "@v2/contracts";
import { refusalHttp } from "@v2/http/app";

import { resolveCanvasService } from "@/src/server/canvas-service";
import { requireActor } from "@/src/server/identity/actor";
import { loadWorkspaceView } from "@/src/server/workspace-view";

export async function GET(
  request: Request,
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

  const view = await loadWorkspaceView(workspaceId, session, request.headers);
  if (view.state === "refused") {
    const reply = refusalHttp({ code: view.code, error: view.message });
    return Response.json(reply.body, { status: reply.status });
  }

  const token = mintRoomToken({
    audience: "canvas",
    userId: session.actor.userId,
    roomId: workspaceId,
    organizationId: session.actor.organizationId,
    permission: view.readOnly ? "read" : "write",
    readOnly: view.readOnly,
    secret: canvasService.secret,
  });

  return Response.json(
    { url: canvasService.wsUrl, token, readOnly: view.readOnly },
    { headers: { "cache-control": "no-store" } },
  );
}
