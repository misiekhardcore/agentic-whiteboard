import { refusalHttp } from "@v2/http/app";

import { loadThread } from "@/src/server/agent-runs";
import { requireActor } from "@/src/server/identity/actor";

export async function GET(request: Request): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to read the conversation." }, { status: 401 });
  }

  const threadId = new URL(request.url).searchParams.get("threadId");
  if (threadId === null || threadId.length === 0) {
    return Response.json({ error: "A thread is named by its id." }, { status: 400 });
  }

  const outcome = await loadThread(session, threadId);

  if (outcome.state === "refused") {
    const reply = refusalHttp({ code: outcome.code, error: outcome.message });
    return Response.json(reply.body, { status: reply.status });
  }

  if (outcome.state === "unavailable") {
    return Response.json({ error: outcome.message }, { status: 503 });
  }

  return Response.json(outcome.thread, { headers: { "cache-control": "no-store" } });
}
