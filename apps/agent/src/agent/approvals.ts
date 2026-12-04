import type { AgentApproval } from "@v2/contracts";
import type { AgentStores } from "@v2/db";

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
  };
}

export type ApprovalStore = ReturnType<typeof createApprovalStore>;
