import type { AgentRun } from "@v2/db";

import type { PendingApproval } from "../agent/messages";
import type { ToolCatalog } from "../agent/tools";

import type { Resolved } from "./context";
import { contextOf } from "./context";

const MEMBERSHIP_LOST = "You no longer have access to this workspace.";

export async function pendingView(
  deps: Resolved,
  run: AgentRun,
  call: {
    toolCallId: string;
    capability: string;
    args: Record<string, unknown>;
    description: string;
  },
): Promise<PendingApproval> {
  const view = (description: string, unavailableReason: string | null): PendingApproval => ({
    toolCallId: call.toolCallId,
    description,
    unavailableReason,
  });

  let prepared: Awaited<ReturnType<ToolCatalog["prepare"]>>;
  try {
    prepared = await deps.catalog.prepare(
      { id: call.toolCallId, name: call.capability, args: call.args },
      contextOf(run),
    );
  } catch (error) {
    const reason =
      error instanceof Error ? error.message : "This change cannot be prepared right now.";
    return view(reason, reason);
  }

  if (prepared.kind === "refused") {
    const output: unknown = prepared.result.output;
    const error =
      typeof output === "object" && output !== null && "error" in output ? output.error : undefined;
    const reason = typeof error === "string" ? error : "This change cannot be prepared right now.";
    return view(reason, reason);
  }

  const member = await deps.store.actorStillValid(run.memberId);
  if (!member) {
    return view(prepared.prepared.description, MEMBERSHIP_LOST);
  }

  const eligibility = await deps.catalog.availability({
    prepared: prepared.prepared,
    approverUserId: run.userId,
    run: contextOf(run),
  });

  return view(prepared.prepared.description, eligibility.available ? null : eligibility.reason);
}
