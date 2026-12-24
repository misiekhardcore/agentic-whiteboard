import type { CanvasAppType } from "@v2/collab/app-type";
import { IDEMPOTENCY_KEY_PATTERN } from "@v2/contracts";
import { refusalHttp } from "@v2/http/app";
import { createClient } from "@v2/http/client";

import { resolveCanvasService } from "@/src/server/canvas-service";
import { requireActor } from "@/src/server/identity/actor";
import { loadWorkspaceView } from "@/src/server/workspace-view";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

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

  const view = await loadWorkspaceView(workspaceId, session, request.headers);
  if (view.state === "refused") {
    const reply = refusalHttp({ code: view.code, error: view.message });
    return Response.json(reply.body, { status: reply.status });
  }

  const client = createClient<CanvasAppType>(canvas.httpUrl, {
    bearer: canvas.secret,
    fetch,
  });

  const ackUnknown: unknown = client;
  const ackClient = ackUnknown as {
    ack: {
      ":roomId": {
        $post: (args: { param: { roomId: string }; json?: unknown }) => Promise<Response>;
      };
    };
  };

  const upstream = await ackClient.ack[":roomId"]
    .$post({
      param: { roomId: workspaceId },
      json: { actionId: body.actionId, revision: body.revision },
    })
    .catch(() => null);

  if (upstream === null) {
    return Response.json({ error: "The canvas service is not answering." }, { status: 502 });
  }

  const payload: unknown = await upstream.json().catch(() => ({}));
  return Response.json(payload, { status: upstream.status });
}
