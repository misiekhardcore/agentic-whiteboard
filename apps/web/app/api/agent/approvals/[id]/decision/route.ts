import { isApprovalDecision } from "@v2/contracts";

import { decideApproval } from "@/src/server/agent-runs";
import { requireActor } from "@/src/server/identity/actor";

/**
 * One parked card's answer. The session names who answered; the browser never
 * carries the approver's id, and the agent re-reads that person's membership
 * before it resumes the run.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to answer this approval." }, { status: 401 });
  }

  const body: unknown = await request.json().catch(() => null);
  if (!isApprovalDecision(body)) {
    return Response.json(
      { error: "Answer with approve, reject or revise — and a note to revise." },
      { status: 400 },
    );
  }

  const { id } = await params;
  const outcome = await decideApproval(session, id, body);

  if (outcome.state === "refused") {
    return Response.json({ error: outcome.message }, { status: outcome.status });
  }

  return Response.json({ status: outcome.status }, { headers: { "cache-control": "no-store" } });
}
