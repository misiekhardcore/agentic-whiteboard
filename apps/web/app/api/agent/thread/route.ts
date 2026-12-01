import { loadThread } from "@/src/server/agent-runs";
import { requireActor } from "@/src/server/identity/actor";

/**
 * A reload, a restarted agent process and a fresh browser all read this same
 * body, because the checkpoint is the transcript.
 */
export async function GET(request: Request): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to read the conversation." }, { status: 401 });
  }

  const workspaceId = new URL(request.url).searchParams.get("workspaceId");
  if (workspaceId === null || workspaceId.length === 0) {
    return Response.json({ error: "Name the workspace." }, { status: 400 });
  }

  const outcome = await loadThread(session, workspaceId);

  if (outcome.state === "refused") {
    return Response.json({ error: "That workspace could not be found." }, { status: 404 });
  }

  if (outcome.state === "unavailable") {
    return Response.json({ error: outcome.message }, { status: 503 });
  }

  return Response.json(outcome.thread, { headers: { "cache-control": "no-store" } });
}
