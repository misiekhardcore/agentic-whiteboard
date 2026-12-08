import { loadDashboardThread } from "@/src/server/agent-runs";
import { requireActor } from "@/src/server/identity/actor";

export async function GET(): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to read the conversation." }, { status: 401 });
  }

  const outcome = await loadDashboardThread(session);

  if (outcome.state === "refused") {
    return Response.json({ error: "That conversation could not be found." }, { status: 404 });
  }

  if (outcome.state === "unavailable") {
    return Response.json({ error: outcome.message }, { status: 503 });
  }

  return Response.json(outcome.thread, { headers: { "cache-control": "no-store" } });
}
