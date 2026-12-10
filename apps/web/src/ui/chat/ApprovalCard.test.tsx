import type { AgentApprovalView } from "@v2/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ApprovalCard } from "./ApprovalCard";

function approval(overrides: Partial<AgentApprovalView> = {}): AgentApprovalView {
  return {
    runId: "run-1",
    toolCallId: "call-1",
    capability: "workspace.archive",
    input: { workspaceId: "ws-1" },
    description: "Archive a workspace; its document becomes read-only.",
    available: true,
    unavailableReason: null,
    ...overrides,
  };
}

function textOf(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}

describe("the approval card", () => {
  it("offers approve and reject when the person may perform the action", () => {
    const text = textOf(
      renderToStaticMarkup(<ApprovalCard approval={approval()} onDecide={() => {}} />),
    );

    expect(text).toContain("Approve");
    expect(text).toContain("Reject");
  });

  it("is unavailable, with the reason, when the person may not perform the action", () => {
    const text = textOf(
      renderToStaticMarkup(
        <ApprovalCard
          approval={approval({
            available: false,
            unavailableReason: "You no longer have access to this workspace.",
          })}
          onDecide={() => {}}
        />,
      ),
    );

    expect(text).toContain("Archive a workspace");
    expect(text).toContain("You no longer have access to this workspace.");
    expect(text).not.toContain("Approve");
    expect(text).not.toContain("Reject");
  });
});
