import type { AgentRunStatus } from "./agent";
import { isRecord } from "./guards";

export const DEFAULT_CHAT_TITLE = "New chat";

export const CHAT_TITLE_MAX = 120;

export const ARCHIVED_THREAD_LIFETIME_DAYS = 30;

export const CHAT_BRANCH_ORIGIN = "Branched from this message";

export const CHAT_BRANCH_MARKER = "This is where the chat branched.";

export const CHAT_EDIT_MISSING =
  "That prompt is no longer part of this chat. Reload the chat and try again.";

export const CHAT_EDIT_COPIED =
  "This prompt is history from the chat this one branched from, so it cannot be edited. Continue the branch with a new prompt.";

export const CHAT_BRANCH_MISSING =
  "That message is no longer part of this chat. Reload the chat and try again.";

export const CHAT_BRANCH_UNFINISHED =
  "The agent is still working on this reply. Stop it or wait for it to finish, then branch.";

export const CHAT_EDIT_BUSY =
  "The agent is still working in this chat. Stop it or wait for it to finish, then edit the prompt.";

export const CHAT_RETRY_REFUSED =
  "Only the newest reply that failed can be retried. Edit its prompt to run the turn again.";

export type ChatThreadContext = {
  workspaceId: string;
  workspaceName: string | null;
};

export type ChatThreadBranch = {
  threadId: string;
  messageId: string;
};

export type ChatThreadSummary = {
  id: string;
  title: string;
  context: ChatThreadContext | null;
  lastActivityAt: string;
  archivedAt: string | null;
  branchedFrom: ChatThreadBranch | null;
};

export type ChatThreadPage = {
  threads: ChatThreadSummary[];
  nextCursor: string | null;
  total: number;
};

function isChatThreadContext(value: unknown): value is ChatThreadContext {
  if (!isRecord(value)) return false;
  return (
    typeof value.workspaceId === "string" &&
    (value.workspaceName === null || typeof value.workspaceName === "string")
  );
}

function isChatThreadBranch(value: unknown): value is ChatThreadBranch {
  if (!isRecord(value)) return false;
  return typeof value.threadId === "string" && typeof value.messageId === "string";
}

export function isChatThreadSummary(value: unknown): value is ChatThreadSummary {
  if (!isRecord(value)) return false;

  return (
    typeof value.id === "string" &&
    typeof value.title === "string" &&
    (value.context === null || isChatThreadContext(value.context)) &&
    typeof value.lastActivityAt === "string" &&
    (value.archivedAt === null || typeof value.archivedAt === "string") &&
    (value.branchedFrom === null || isChatThreadBranch(value.branchedFrom))
  );
}

export function readChatThreadSummary(value: unknown): ChatThreadSummary | null {
  return isChatThreadSummary(value) ? value : null;
}

export type ChatMessageIntent = "append" | "retry" | "rewind";

export function chatMessageIntent({
  text,
  target,
  isNewest,
  runStatus,
}: {
  text: string;
  target: { text: string } | null;
  isNewest: boolean;
  runStatus: AgentRunStatus | null;
}): ChatMessageIntent {
  if (target === null) return "append";

  const unchanged = target.text.trim() === text.trim();
  if (isNewest && runStatus === "failed" && unchanged) return "retry";

  return "rewind";
}

export function threadTitleFromMessage(text: string): string {
  const line = text.trim().split("\n")[0] ?? "";
  const collapsed = line.replace(/\s+/g, " ").trim();

  if (collapsed.length === 0) return DEFAULT_CHAT_TITLE;
  if (collapsed.length <= CHAT_TITLE_MAX) return collapsed;

  return `${collapsed.slice(0, CHAT_TITLE_MAX - 1)}…`;
}
