import type { AgentApprovalView, AgentThread } from "@v2/contracts";

export type ChatRun = Pick<AgentThread, "runId" | "status" | "abortReason">;

export const IDLE_RUN: ChatRun = { runId: null, status: "idle", abortReason: null };

export type ChatRunState = {
  run: ChatRun;
  approvals: AgentApprovalView[];
  deciding: string | null;
  decisionError: string | null;
  composerNotice: string | null;
  draft: string;
};

export const initialChatRunState: ChatRunState = {
  run: IDLE_RUN,
  approvals: [],
  deciding: null,
  decisionError: null,
  composerNotice: null,
  draft: "",
};

export type ChatRunAction =
  | { type: "thread-shown"; run: ChatRun; approvals: AgentApprovalView[] }
  | { type: "thread-cleared" }
  | { type: "deciding"; toolCallId: string | null }
  | { type: "decision-failed"; message: string }
  | { type: "notice"; message: string | null }
  | { type: "drafted"; text: string };

export function chatRunReducer(state: ChatRunState, action: ChatRunAction): ChatRunState {
  switch (action.type) {
    case "thread-shown":
      return { ...state, run: action.run, approvals: action.approvals };
    case "thread-cleared":
      return { ...state, run: IDLE_RUN, approvals: [] };
    case "deciding":
      return { ...state, deciding: action.toolCallId };
    case "decision-failed":
      return { ...state, decisionError: action.message };
    case "notice":
      return { ...state, composerNotice: action.message };
    case "drafted":
      return { ...state, draft: action.text };
  }
}
