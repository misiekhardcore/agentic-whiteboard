import type { AgentApproval, ApprovalCard } from "@v2/contracts";
import type { AgentStores } from "@v2/db";

/**
 * What the model reads when a person declines. The middleware answers the call
 * with this text, so the product's wording and the two-replan budget live here
 * instead of in a graph node.
 */
export function declineMessage(input: {
  card: ApprovalCard;
  decision: "reject" | "revise";
  note: string | null;
  /** Declines with a note this conversation already asked the agent to revise. */
  priorRevisions: number;
}): string {
  const { card, decision, note, priorRevisions } = input;

  if (decision === "reject") {
    const theirNote = note === null ? "" : ` Their note: ${note}`;
    return `The person did not approve "${card.title}" for ${card.target}. Nothing was changed.${theirNote}`;
  }

  // Two replans is the budget: a third asking is the disagreement, not more work
  // for the model to guess at.
  return priorRevisions >= 2
    ? `The person asked you to revise this change twice and this is their final answer: ${note ?? ""}. Nothing was changed. Do not propose this change again.`
    : `The person asked you to revise "${card.title}" for ${card.target}: ${note ?? ""}. Nothing was changed. Propose a different change.`;
}

/**
 * How long a card stays answerable. A decision that arrives later is refused
 * rather than applied to work whose context moved on, and the checkpoint can be
 * resumed by any process for as long as the row is live.
 */
export const APPROVAL_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * The durable half of the graph's interrupt. The graph hands over what it knows
 * (the run, the call, the card) and gets back the row it will read again on
 * commit; nothing in this module decides whether the call may proceed.
 */
export function createApprovalStore(
  store: AgentStores,
  options: { newId: () => string; now: () => Date },
) {
  return {
    async park(input: {
      run: { runId: string; conversationId: string; requestedByUserId: string };
      toolCallId: string;
      capability: string;
      approval: AgentApproval["approval"];
      args: unknown;
      card: AgentApproval["card"];
    }): Promise<AgentApproval> {
      return store.createApproval(
        {
          id: options.newId(),
          runId: input.run.runId,
          conversationId: input.run.conversationId,
          toolCallId: input.toolCallId,
          capability: input.capability,
          approval: input.approval,
          input: input.args,
          card: input.card,
          requestedByUserId: input.run.requestedByUserId,
          expiresAt: new Date(options.now().getTime() + APPROVAL_TTL_MS),
        },
        options.now(),
      );
    },

    get(id: string): Promise<AgentApproval | null> {
      return store.getApproval(id);
    },

    /** The parked call's row, read by the resume that answers it. */
    forCall(runId: string, toolCallId: string): Promise<AgentApproval | null> {
      return store.approvalForCall(runId, toolCallId);
    },

    /** How many declines with a note this conversation has already seen. */
    revisions(conversationId: string): Promise<number> {
      return store.revisionsIn(conversationId);
    },
  };
}

export type ApprovalStore = ReturnType<typeof createApprovalStore>;
