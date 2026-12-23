import { refusalHttp } from "@v2/http/app";

import { stopRun } from "@/src/server/agent-runs";
import { requireActor } from "@/src/server/identity/actor";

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
    const reply = refusalHttp({ code: "not-found", error: "That run could not be found." });
    return Response.json(reply.body, { status: reply.status });
  }

  return Response.json({ status }, { headers: { "cache-control": "no-store" } });
}
