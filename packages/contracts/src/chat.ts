export const DEFAULT_CHAT_TITLE = "New chat";

export const CHAT_TITLE_MAX = 120;

export const ARCHIVED_THREAD_LIFETIME_DAYS = 30;

export type ChatThreadContext = {
  workspaceId: string;
  workspaceName: string | null;
};

export type ChatThreadSummary = {
  id: string;
  title: string;
  context: ChatThreadContext | null;
  lastActivityAt: string;
  archivedAt: string | null;
};

export type ChatThreadPage = {
  threads: ChatThreadSummary[];
  nextCursor: string | null;
  total: number;
};

export function threadTitleFromMessage(text: string): string {
  const line = text.trim().split("\n")[0] ?? "";
  const collapsed = line.replace(/\s+/g, " ").trim();

  if (collapsed.length === 0) return DEFAULT_CHAT_TITLE;
  if (collapsed.length <= CHAT_TITLE_MAX) return collapsed;

  return `${collapsed.slice(0, CHAT_TITLE_MAX - 1)}…`;
}
