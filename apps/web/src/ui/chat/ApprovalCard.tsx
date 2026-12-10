"use client";

import { ToolApproval } from "@konopskidev/ui/components/ai/tool-approval";
import type { AgentApprovalView, ApprovalDecision } from "@v2/contracts";
import type { DynamicToolUIPart } from "ai";

function partOf(approval: AgentApprovalView): DynamicToolUIPart {
  return {
    type: "dynamic-tool",
    toolName: approval.capability,
    toolCallId: approval.toolCallId,
    state: "approval-requested",
    input: approval.input,
    approval: { id: approval.toolCallId, descriptor: approval.description },
  };
}

export function ApprovalCard({
  approval,
  onDecide,
}: {
  approval: AgentApprovalView;
  onDecide: (decision: ApprovalDecision) => void;
}) {
  if (approval.unavailableReason !== null) {
    return (
      <div
        data-testid="approval-card"
        data-state="unavailable"
        className="flex w-full min-w-0 flex-col gap-2 rounded-sm border border-input p-3 text-sm"
      >
        <p className="font-medium wrap-break-word text-foreground">{approval.capability}</p>
        <p className="text-xs text-muted-foreground">{approval.description}</p>
        <p role="status" className="text-xs text-destructive">
          {approval.unavailableReason}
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
