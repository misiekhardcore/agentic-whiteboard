import type { AgentApprovalView, AgentThread } from "@v2/contracts";

export type ChatRun = Pick<AgentThread, "runId" | "status" | "abortReason">;

export const IDLE_RUN: ChatRun = { runId: null, status: "idle", abortReason: null };

export type ChatTurnWatch = { awaiting: boolean; observed: boolean };

export const idleTurnWatch: ChatTurnWatch = { awaiting: false, observed: false };

export function turnAwaiting(): ChatTurnWatch {
  return { awaiting: true, observed: false };
}

export type ChatTurnStatus = "ready" | "submitted" | "streaming" | "error";

export function watchTurn(
  watch: ChatTurnWatch,
  status: ChatTurnStatus,
): { watch: ChatTurnWatch; settled: boolean } {
  if (!watch.awaiting) return { watch, settled: false };

  if (status === "submitted" || status === "streaming") {
    return { watch: { awaiting: true, observed: true }, settled: false };
  }

  if (status === "error" || watch.observed) {
    return { watch: idleTurnWatch, settled: true };
  }

  return { watch, settled: false };
}

export type ChatRunState = {
  run: ChatRun;
  approvals: AgentApprovalView[];
  deciding: string | null;
  decisionError: string | null;
  composerNotice: string | null;
  draft: string;
  editingMessageId: string | null;
};

export const initialChatRunState: ChatRunState = {
  run: IDLE_RUN,
  approvals: [],
  deciding: null,
  decisionError: null,
  composerNotice: null,
  draft: "",
  editingMessageId: null,
};

export type ChatRunAction =
  | { type: "thread-shown"; run: ChatRun; approvals: AgentApprovalView[] }
  | { type: "thread-cleared" }
  | { type: "deciding"; toolCallId: string | null }
  | { type: "decision-failed"; message: string }
  | { type: "notice"; message: string | null }
  | { type: "drafted"; text: string }
  | { type: "edit-started"; messageId: string; text: string }
  | { type: "edit-cleared" };

export function chatRunReducer(state: ChatRunState, action: ChatRunAction): ChatRunState {
  switch (action.type) {
    case "thread-shown":
      return { ...state, run: action.run, approvals: action.approvals, editingMessageId: null };
    case "thread-cleared":
      return { ...state, run: IDLE_RUN, approvals: [], editingMessageId: null };
    case "deciding":
      return {
        ...state,
        deciding: action.toolCallId,
        decisionError: action.toolCallId === null ? state.decisionError : null,
      };
    case "decision-failed":
      return { ...state, decisionError: action.message };
    case "notice":
      return { ...state, composerNotice: action.message };
    case "drafted":
      return { ...state, draft: action.text };
    case "edit-started":
      return { ...state, draft: action.text, editingMessageId: action.messageId };
    case "edit-cleared":
      return { ...state, editingMessageId: null };
  }
}
