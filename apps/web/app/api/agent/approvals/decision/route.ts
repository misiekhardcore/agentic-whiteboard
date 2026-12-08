import { isApprovalDecision } from "@v2/contracts";
import type { ApprovalDecision } from "@v2/contracts";

import { decideApproval } from "@/src/server/agent-runs";
import { requireActor } from "@/src/server/identity/actor";

export async function POST(request: Request): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to answer this approval." }, { status: 401 });
  }

  const body: unknown = await request.json().catch(() => null);
  if (
    typeof body !== "object" ||
    body === null ||
    !isApprovalDecision(body) ||
    typeof (body as { runId?: unknown }).runId !== "string" ||
    typeof (body as { toolCallId?: unknown }).toolCallId !== "string" ||
    (body.decision === "revise" && (body.note ?? "").trim().length === 0)
  ) {
    return Response.json(
      {
        error: "Answer the run and call with approve, reject or revise — and a note to revise.",
      },
      { status: 400 },
    );
  }

  const answer = body as ApprovalDecision & { runId: string; toolCallId: string };
  const outcome = await decideApproval(
    session,
    { runId: answer.runId, toolCallId: answer.toolCallId },
    body,
  );

  if (outcome.state === "refused") {
    return Response.json({ error: outcome.message }, { status: outcome.httpStatus });
  }

  return Response.json({ status: outcome.runStatus }, { headers: { "cache-control": "no-store" } });
}
