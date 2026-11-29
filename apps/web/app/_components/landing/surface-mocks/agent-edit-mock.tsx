import { Check, X } from "lucide-react";

import { MockFrame } from "./mock-frame";

/**
 * An agent edit as the product shows it: a proposed block with its before and
 * after, and the two decisions that can be made about it. Markup, not a
 * screenshot, so it follows both themes and the width of its column.
 */
export function AgentEditMock() {
  return (
    <MockFrame file="checkout-spec.doc">
      <div className="aspect-4/3 overflow-hidden bg-card px-5 py-4">
        <div className="flex items-center justify-between gap-3">
          <p className="font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
            Proposed change
          </p>
          <span className="rounded-sm border border-primary/30 bg-primary/5 px-1.5 py-0.5 font-mono text-[9px] tracking-widest text-primary uppercase">
            Awaiting approval
          </span>
        </div>

        <p className="mt-2.5 text-xs font-semibold text-foreground">
          Review step · 1 block replaced
        </p>

        <div className="mt-3 space-y-1 rounded-sm border bg-muted/40 p-2 font-mono text-[10px] leading-relaxed">
          <p className="flex gap-2 text-destructive">
            <span aria-hidden="true">−</span>
            <span className="line-through opacity-70">
              Customers move from cart to confirmation in three steps.
            </span>
          </p>
          <p className="flex gap-2 text-success">
            <span aria-hidden="true">+</span>
            <span>Customers move from cart to confirmation in three steps, each reversible.</span>
          </p>
        </div>

        <div className="mt-3 flex items-center gap-2 text-[10px] text-muted-foreground">
          <span className="size-1.5 rounded-full bg-chart-4" />
          Proposed by the agent · 2 min ago
        </div>

        <div className="mt-4 flex items-center gap-2">
          <span className="flex items-center gap-1 rounded-sm bg-primary px-2 py-1 text-[10px] font-semibold text-primary-foreground">
            <Check className="size-3" />
            Approve
          </span>
          <span className="flex items-center gap-1 rounded-sm border px-2 py-1 text-[10px] font-medium text-muted-foreground">
            <X className="size-3" />
            Reject
          </span>
        </div>
      </div>
    </MockFrame>
  );
}
