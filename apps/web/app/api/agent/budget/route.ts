import { exhaustionMessage, invoke, runBudgetRead } from "@v2/capabilities";

import { capabilityContext } from "@/src/server/capability-context";
import { requireActor } from "@/src/server/identity/actor";

export async function GET(request: Request): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to see your credits." }, { status: 401 });
  }

  const result = await invoke(runBudgetRead, capabilityContext(session, request.headers), {});

  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: result.code === "not-found" ? 404 : 403 },
    );
  }

  return Response.json(
    {
      budget: result.budget,
      message: result.budget.allowed ? null : exhaustionMessage(result.budget),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
