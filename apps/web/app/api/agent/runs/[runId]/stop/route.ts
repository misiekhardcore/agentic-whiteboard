import { stopRun } from "@/src/server/agent-runs";
import { requireActor } from "@/src/server/identity/actor";

/** Stopping is the person's own act, checked against the run row they own. */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ runId: string }> },
): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to stop the agent." }, { status: 401 });
  }

  const { runId } = await params;
  const status = await stopRun(session, runId);

  if (status === null) {
    return Response.json({ error: "That run could not be found." }, { status: 404 });
  }

  return Response.json({ status }, { headers: { "cache-control": "no-store" } });
}
