import { mintRoomToken } from "@v2/contracts";

import { resolveCanvasService } from "@/src/server/canvas-service";
import { requireActor } from "@/src/server/identity/actor";

/** GET /api/workspaces/:id/canvas/token */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string }> },
): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to open a canvas." }, { status: 401 });
  }

  const { workspaceId } = await params;

  const canvasService = resolveCanvasService();
  if (canvasService === null) {
    return Response.json({ error: "The canvas service is not configured." }, { status: 503 });
  }

  const token = mintRoomToken({
    audience: "canvas" as const,
    userId: session.actor.userId,
    roomId: workspaceId,
    accountId: session.actor.accountId,
    permission: "write" as const,
    readOnly: false,
    secret: canvasService.secret,
  });

  return Response.json(
    { url: canvasService.wsUrl, token },
    { headers: { "cache-control": "no-store" } },
  );
}
