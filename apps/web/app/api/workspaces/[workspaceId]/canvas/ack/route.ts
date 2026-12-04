import { IDEMPOTENCY_KEY_PATTERN } from "@v2/contracts";

import { resolveCanvasService } from "@/src/server/canvas-service";
import { getDependencies } from "@/src/server/dependencies";
import { requireActor } from "@/src/server/identity/actor";
import { loadWorkspaceView } from "@/src/server/workspace-view";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The open board's confirmation that it applied the records it was handed.
 * The browser cannot present the service secret, so the app forwards the ack
 * after authorizing the session against the same workspace.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string }> },
): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to confirm this canvas action." }, { status: 401 });
  }

  const { workspaceId } = await params;
  const body: unknown = await request.json().catch(() => null);

  if (
    !isRecord(body) ||
    typeof body.actionId !== "string" ||
    !IDEMPOTENCY_KEY_PATTERN.test(body.actionId) ||
    typeof body.revision !== "number" ||
    !Number.isInteger(body.revision)
  ) {
    return Response.json({ error: "An ack needs an action id and a revision." }, { status: 400 });
  }

  const canvas = resolveCanvasService();
  if (canvas === null) {
    return Response.json({ error: "The canvas service is not configured." }, { status: 503 });
  }

  const view = await loadWorkspaceView(workspaceId, session.actor, getDependencies());
  if (view.state === "refused") {
    return Response.json(
      { error: view.message },
      { status: view.code === "not-found" ? 404 : 403 },
    );
  }

  const upstream = await fetch(`${canvas.httpUrl}/ack/${encodeURIComponent(workspaceId)}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${canvas.secret}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ actionId: body.actionId, revision: body.revision }),
    cache: "no-store",
  }).catch(() => null);

  if (upstream === null) {
    return Response.json({ error: "The canvas service is not answering." }, { status: 502 });
  }

  const payload: unknown = await upstream.json().catch(() => ({}));
  return Response.json(payload, { status: upstream.status });
}
