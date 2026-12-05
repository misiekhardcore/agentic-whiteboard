"use client";

import { ToolApproval } from "@konopskidev/ui/components/ai/tool-approval";
import type { AgentApprovalView, ApprovalDecision } from "@v2/contracts";
import type { DynamicToolUIPart } from "ai";

/**
 * The parked call as the AI SDK's own approval part, so the kit draws it: the
 * card looks like every other tool call in the conversation instead of a panel
 * of its own.
 *
 * The card is rebuilt from the checkpoint's interrupt, so it is always a call
 * waiting for this person; its tool call id is what the answer names.
 */
function partOf(approval: AgentApprovalView): DynamicToolUIPart {
  const descriptor = `${approval.card.title} — ${approval.card.target}. ${approval.card.consequence}`;

  return {
    type: "dynamic-tool",
    toolName: approval.capability,
    toolCallId: approval.toolCallId,
    state: "approval-requested",
    input: approval.input,
    approval: { id: approval.toolCallId, descriptor },
  };
}

/**
 * The person's answer to a parked call.
 *
 * The kit offers approve and decline, and the decline can carry a note. In this
 * product a note is a revise — the agent re-plans with it — so the field says so
 * and the label stays honest.
 */
export function ApprovalCard({
  approval,
  onDecide,
}: {
  approval: AgentApprovalView;
  onDecide: (decision: ApprovalDecision) => void;
}) {
  // Approving would be refused downstream, so the refusal is visible before the
  // buttons: the card still names the call, without offering a dead answer.
  if (!approval.canDecide) {
    return (
      <div
        data-testid="approval-card"
        className="flex w-full min-w-0 flex-col gap-1.5 rounded-sm border border-input p-3 text-sm"
      >
        <p className="font-medium">{approval.card.title}</p>
        <p className="text-muted-foreground">
          Target: <span className="font-medium text-foreground">{approval.card.target}</span>.{" "}
          {approval.card.consequence}
        </p>
        <p className="text-xs text-destructive">
          You could not make this change yourself right now, so you cannot approve it.
        </p>
      </div>
    );
  }

  return (
    <ToolApproval
      data-testid="approval-card"
      part={partOf(approval)}
      onApprove={() => onDecide({ decision: "approve" })}
      onDeny={({ reason }) => {
        const note = reason?.trim() ?? "";
        onDecide(note.length === 0 ? { decision: "reject" } : { decision: "revise", note });
      }}
      labels={{
        decline: "Reject",
        reason: "What should the agent change? (optional)",
        reasonPlaceholder: "A note asks the agent to propose a different change",
      }}
    />
  );
}
