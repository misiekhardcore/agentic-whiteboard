"use client";

import { Button } from "@konopskidev/ui/components/button";
import { Card } from "@konopskidev/ui/components/card";
import type { AgentApprovalView, ApprovalDecision } from "@v2/contracts";
import { useState } from "react";

/**
 * The parked write, as the person answers it. The card names the operation, its
 * exact target and what approving it does; the model contributes none of that.
 * Approve is disabled when the person looking could not make the change
 * themselves, so the refusal is visible before they press it.
 */
export function ApprovalCard({
  approval,
  busy,
  onDecide,
}: {
  approval: AgentApprovalView;
  busy: boolean;
  onDecide: (decision: ApprovalDecision) => void;
}) {
  const [note, setNote] = useState("");
  const [revising, setRevising] = useState(false);

  return (
    <Card className="gap-3 border-border bg-muted/40 p-4" data-testid="approval-card">
      <div className="flex flex-col gap-1.5">
        <p className="text-sm font-medium">{approval.card.title}</p>
        <p className="text-sm text-muted-foreground">
          Target: <span className="font-medium text-foreground">{approval.card.target}</span>
        </p>
        <p className="text-sm text-muted-foreground">{approval.card.consequence}</p>
        <p className="text-xs text-muted-foreground">
          {approval.approval === "destructive"
            ? "Nothing is removed until you approve, and an approval cannot be undone."
            : "Waiting for your decision. Nothing changes until you approve."}
        </p>
      </div>

      {revising ? (
        <textarea
          className="min-h-16 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
          aria-label="What should the agent change?"
          placeholder="Tell the agent what to do differently"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          data-testid="approval-approve"
          disabled={busy || !approval.canDecide}
          onClick={() => onDecide({ decision: "approve" })}
        >
          Approve
        </Button>
        <Button
          size="sm"
          variant="outline"
          data-testid="approval-reject"
          disabled={busy}
          onClick={() => onDecide({ decision: "reject" })}
        >
          Reject
        </Button>

        {revising ? (
          <Button
            size="sm"
            variant="outline"
            data-testid="approval-revise"
            disabled={busy || note.trim().length === 0}
            onClick={() => onDecide({ decision: "revise", note: note.trim() })}
          >
            Send revision
          </Button>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            data-testid="approval-revise-start"
            disabled={busy || !approval.canDecide}
            onClick={() => setRevising(true)}
          >
            Revise…
          </Button>
        )}
      </div>

      {approval.canDecide ? null : (
        <p className="text-xs text-destructive">
          You could not make this change yourself right now, so you cannot approve it.
        </p>
      )}
    </Card>
  );
}
