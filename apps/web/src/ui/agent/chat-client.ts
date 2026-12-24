import { isRunBudget, type RunBudget } from "@v2/capabilities";
import {
  isChatThreadSummary,
  isRecord,
  readAgentThread,
  type AgentThread,
  type ApprovalDecision,
  type ChatThreadSummary,
} from "@v2/contracts";
import { readErrorText } from "@v2/http/client";

const AGENT_THREAD_URL = "/api/agent/thread";

const AGENT_THREADS_URL = "/api/agent/threads";

export const AGENT_TURNS_URL = "/api/agent/turns";

export type RunBudgetPayload = { budget: RunBudget; message: string | null };

export type ChatQueueItem = {
  id: string;
  threadId: string;
  text: string;
  position: number;
  createdAt: string;
};

export type ChatQueuePayload = { paused: boolean; items: ChatQueueItem[] };

function isRunBudgetPayload(value: unknown): value is RunBudgetPayload {
  return (
    isRecord(value) &&
    isRunBudget(value.budget) &&
    (value.message === null || typeof value.message === "string")
  );
}

function isChatQueueItem(value: unknown): value is ChatQueueItem {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.threadId === "string" &&
    typeof value.text === "string" &&
    typeof value.position === "number" &&
    typeof value.createdAt === "string"
  );
}

function readThreadFrom(value: unknown): ChatThreadSummary | null {
  if (!isRecord(value) || !isChatThreadSummary(value.thread)) return null;
  return value.thread;
}

export async function fetchRunBudget(): Promise<RunBudgetPayload | { error: string }> {
  try {
    const response = await fetch("/api/agent/budget", { cache: "no-store" });

    if (!response.ok) {
      return { error: await errorFrom(response, "Your credits could not be read.") };
    }

    const body: unknown = await response.json();
    if (!isRunBudgetPayload(body)) return { error: "Your credits could not be read." };

    return body;
  } catch {
    return { error: "Your credits could not be read." };
  }
}

function errorFrom(response: Response, fallback: string): Promise<string> {
  return readErrorText(response, fallback);
}

export async function fetchThread(threadId: string): Promise<AgentThread | { error: string }> {
  try {
    const response = await fetch(`${AGENT_THREAD_URL}?threadId=${encodeURIComponent(threadId)}`, {
      cache: "no-store",
    });

    if (!response.ok) {
      return { error: await errorFrom(response, "The conversation could not be read.") };
    }

    const thread = readAgentThread(await response.json());

    if (thread === null) return { error: "The conversation could not be read." };

    return thread;
  } catch {
    return { error: "The conversation could not be read." };
  }
}

export type ThreadsAnswer = { threads: ChatThreadSummary[] } | { error: string };

export async function fetchThreads(): Promise<ThreadsAnswer> {
  try {
    const response = await fetch(`${AGENT_THREADS_URL}?archived=1`, { cache: "no-store" });

    if (!response.ok) {
      return { error: await errorFrom(response, "Your chats could not be read.") };
    }

    const body: unknown = await response.json();
    if (!isRecord(body) || !Array.isArray(body.threads)) {
      return { error: "Your chats could not be read." };
    }

    const threads: ChatThreadSummary[] = [];
    for (const candidate of body.threads) {
      if (!isChatThreadSummary(candidate)) return { error: "Your chats could not be read." };
      threads.push(candidate);
    }

    return { threads };
  } catch {
    return { error: "Your chats could not be read." };
  }
}

export type ThreadAnswer = { thread: ChatThreadSummary } | { error: string };

async function threadAnswerFrom(response: Response, fallback: string): Promise<ThreadAnswer> {
  const body: unknown = await response.json().catch(() => null);
  const thread = readThreadFrom(body);
  return thread === null ? { error: fallback } : { thread };
}

export async function newThread(workspaceId?: string): Promise<ThreadAnswer> {
  try {
    const response = await fetch(AGENT_THREADS_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(workspaceId === undefined ? {} : { workspaceId }),
      cache: "no-store",
    });

    if (!response.ok) {
      return { error: await errorFrom(response, "A new chat could not be started.") };
    }

    return threadAnswerFrom(response, "A new chat could not be started.");
  } catch {
    return { error: "A new chat could not be started." };
  }
}

export async function branchThread(input: {
  threadId: string;
  messageId: string;
  workspaceId?: string;
}): Promise<ThreadAnswer> {
  try {
    const response = await fetch(AGENT_THREADS_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        branchFrom: { threadId: input.threadId, messageId: input.messageId },
        ...(input.workspaceId === undefined ? {} : { workspaceId: input.workspaceId }),
      }),
      cache: "no-store",
    });

    if (!response.ok) {
      return { error: await errorFrom(response, "The branch could not be started.") };
    }

    return threadAnswerFrom(response, "The branch could not be started.");
  } catch {
    return { error: "The branch could not be started." };
  }
}

export async function changeThread(
  id: string,
  action: "archive" | "restore",
): Promise<ThreadAnswer> {
  try {
    const response = await fetch(`${AGENT_THREADS_URL}/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action }),
      cache: "no-store",
    });

    if (!response.ok) {
      return { error: await errorFrom(response, "The chat could not be changed.") };
    }

    return threadAnswerFrom(response, "The chat could not be changed.");
  } catch {
    return { error: "The chat could not be changed." };
  }
}

export async function renameThread(id: string, title: string): Promise<ThreadAnswer> {
  try {
    const response = await fetch(`${AGENT_THREADS_URL}/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "rename", title }),
      cache: "no-store",
    });

    if (!response.ok) {
      return { error: await errorFrom(response, "The chat could not be renamed.") };
    }

    return threadAnswerFrom(response, "The chat could not be renamed.");
  } catch {
    return { error: "The chat could not be renamed." };
  }
}

export async function removeThread(id: string): Promise<{ deleted: true } | { error: string }> {
  try {
    const response = await fetch(`${AGENT_THREADS_URL}/${encodeURIComponent(id)}`, {
      method: "DELETE",
      cache: "no-store",
    });

    if (!response.ok) {
      return { error: await errorFrom(response, "The chat could not be deleted.") };
    }

    const body: unknown = await response.json();
    if (!isRecord(body) || body.deleted !== true) {
      return { error: "The chat could not be deleted." };
    }

    return { deleted: true };
  } catch {
    return { error: "The chat could not be deleted." };
  }
}

export async function answerApproval(
  runId: string,
  toolCallId: string,
  decision: ApprovalDecision,
): Promise<{ answered: true } | { error: string }> {
  try {
    const response = await fetch("/api/agent/approvals/decision", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...decision, runId, toolCallId }),
      cache: "no-store",
    });

    if (!response.ok) {
      return { error: await errorFrom(response, "The approval could not be answered.") };
    }

    return { answered: true };
  } catch {
    return { error: "The approval could not reach the server." };
  }
}

export async function stopAgentRun(runId: string): Promise<void> {
  await fetch(`/api/agent/runs/${encodeURIComponent(runId)}/stop`, {
    method: "POST",
  }).catch(() => undefined);
}

export async function fetchQueue(threadId: string): Promise<ChatQueuePayload | { error: string }> {
  try {
    const response = await fetch(`/api/agent/queue?threadId=${encodeURIComponent(threadId)}`, {
      cache: "no-store",
    });

    if (!response.ok) {
      return { error: await errorFrom(response, "The queue could not be read.") };
    }

    const body: unknown = await response.json();
    if (!isRecord(body) || typeof body.paused !== "boolean" || !Array.isArray(body.items)) {
      return { error: "The queue could not be read." };
    }

    const items: ChatQueueItem[] = [];
    for (const candidate of body.items) {
      if (!isChatQueueItem(candidate)) return { error: "The queue could not be read." };
      items.push(candidate);
    }

    return { paused: body.paused, items };
  } catch {
    return { error: "The queue could not be read." };
  }
}

function readItemAnswer(value: unknown): { item: ChatQueueItem } | null {
  if (!isRecord(value) || !isChatQueueItem(value.item)) return null;
  return { item: value.item };
}

function readItemsAnswer(value: unknown): { items: ChatQueueItem[] } | null {
  if (!isRecord(value) || !Array.isArray(value.items)) return null;

  const items: ChatQueueItem[] = [];
  for (const candidate of value.items) {
    if (!isChatQueueItem(candidate)) return null;
    items.push(candidate);
  }

  return { items };
}

function readRemovedAnswer(value: unknown): { itemId: string } | null {
  if (!isRecord(value) || typeof value.itemId !== "string") return null;
  return { itemId: value.itemId };
}

function readPausedAnswer<Paused extends boolean>(paused: Paused) {
  return (value: unknown): { paused: Paused } | null => {
    if (!isRecord(value) || value.paused !== paused) return null;
    return { paused };
  };
}

async function queuePost<Answer>(
  body: Record<string, unknown>,
  fallback: string,
  read: (value: unknown) => Answer | null,
): Promise<Answer | { error: string }> {
  try {
    const response = await fetch("/api/agent/queue", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });

    if (!response.ok) return { error: await errorFrom(response, fallback) };

    const answer = read(await response.json());
    return answer === null ? { error: fallback } : answer;
  } catch {
    return { error: fallback };
  }
}

export function addQueuePrompt(
  threadId: string,
  text: string,
): Promise<{ item: ChatQueueItem } | { error: string }> {
  return queuePost(
    { threadId, action: "add", text },
    "The prompt could not be queued.",
    readItemAnswer,
  );
}

export function editQueuePrompt(
  threadId: string,
  itemId: string,
  text: string,
): Promise<{ item: ChatQueueItem } | { error: string }> {
  return queuePost(
    { threadId, action: "edit", itemId, text },
    "The queued prompt could not be saved.",
    readItemAnswer,
  );
}

export function removeQueuePrompt(
  threadId: string,
  itemId: string,
): Promise<{ itemId: string } | { error: string }> {
  return queuePost(
    { threadId, action: "remove", itemId },
    "The queued prompt could not be removed.",
    readRemovedAnswer,
  );
}

export function reorderQueuePrompts(
  threadId: string,
  ids: readonly string[],
): Promise<{ items: ChatQueueItem[] } | { error: string }> {
  return queuePost(
    { threadId, action: "reorder", ids },
    "The queue order could not be saved.",
    readItemsAnswer,
  );
}

export function sendQueuePromptNow(
  threadId: string,
  itemId: string,
): Promise<{ item: ChatQueueItem } | { error: string }> {
  return queuePost(
    { threadId, action: "send-now", itemId },
    "The prompt could not be sent now.",
    readItemAnswer,
  );
}

export function resumeQueuePrompts(
  threadId: string,
): Promise<{ paused: false } | { error: string }> {
  return queuePost(
    { threadId, action: "resume" },
    "The queue could not be resumed.",
    readPausedAnswer(false),
  );
}

export function pauseQueuePrompts(threadId: string): Promise<{ paused: true } | { error: string }> {
  return queuePost(
    { threadId, action: "pause" },
    "The queue could not be paused.",
    readPausedAnswer(true),
  );
}
