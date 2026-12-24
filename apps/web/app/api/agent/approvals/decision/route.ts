import { isApprovalDecision, isRecord } from "@v2/contracts";
import type { ApprovalDecision } from "@v2/contracts";
import { readJsonBody } from "@v2/http/app";

import { decideApproval } from "@/src/server/agent-runs";
import { requireActor } from "@/src/server/identity/actor";

type ApprovalAnswer = ApprovalDecision & { runId: string; toolCallId: string };

function isApprovalAnswer(value: unknown): value is ApprovalAnswer {
  if (!isRecord(value)) return false;

  const { runId, toolCallId } = value;
  if (typeof runId !== "string" || typeof toolCallId !== "string") return false;

  return isApprovalDecision(value);
}

export async function POST(request: Request): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to answer this approval." }, { status: 401 });
  }

  const body = await readJsonBody(request);
  if (!isApprovalDecision(body)) {
    return Response.json({ error: "Answer with approve, reject or revise." }, { status: 400 });
  }

  if (!isApprovalAnswer(body)) {
    return Response.json(
      {
        error: "Answer the run and call with approve, reject or revise — and a note to revise.",
      },
      { status: 400 },
    );
  }

  if (body.decision === "revise" && (body.note ?? "").trim().length === 0) {
    return Response.json(
      {
        error: "Answer the run and call with approve, reject or revise — and a note to revise.",
      },
      { status: 400 },
    );
  }

  const outcome = await decideApproval(
    session,
    { runId: body.runId, toolCallId: body.toolCallId },
    body,
  );

  if (outcome.state === "refused") {
    return Response.json({ error: outcome.message }, { status: outcome.httpStatus });
  }

  return Response.json({ status: outcome.runStatus }, { headers: { "cache-control": "no-store" } });
}
