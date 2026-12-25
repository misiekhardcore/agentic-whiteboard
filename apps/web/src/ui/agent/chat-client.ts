import { isRunBudget, type RunBudget } from "@v2/capabilities";
import {
  isChatThreadSummary,
  isRecord,
  readAgentThread,
  type AgentThread,
  type ApprovalDecision,
  type ChatThreadSummary,
} from "@v2/contracts";

import { apiClient, apiOutcome } from "@/src/api/client";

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
  const outcome = await apiOutcome(
    () =>
      apiClient().api.agent.budget.$get(undefined, {
        init: { cache: "no-store" },
      }),
    (body) => (isRunBudgetPayload(body) ? { budget: body.budget, message: body.message } : null),
    "Your credits could not be read.",
  );

  return outcome.ok
    ? { budget: outcome.budget, message: outcome.message }
    : { error: outcome.error };
}

export async function fetchThread(threadId: string): Promise<AgentThread | { error: string }> {
  const outcome = await apiOutcome(
    () =>
      apiClient().api.agent.thread.$get({ query: { threadId } }, { init: { cache: "no-store" } }),
    (body) => {
      const thread = readAgentThread(body);
      return thread === null ? null : { thread };
    },
    "The conversation could not be read.",
  );

  return outcome.ok ? outcome.thread : { error: outcome.error };
}

export type ThreadsAnswer = { threads: ChatThreadSummary[] } | { error: string };

export async function fetchThreads(): Promise<ThreadsAnswer> {
  const outcome = await apiOutcome(
    () =>
      apiClient().api.agent.threads.$get(
        { query: { archived: "1" } },
        { init: { cache: "no-store" } },
      ),
    (body) => {
      if (!isRecord(body) || !Array.isArray(body.threads)) return null;
      const threads: ChatThreadSummary[] = [];
      for (const candidate of body.threads) {
        if (!isChatThreadSummary(candidate)) return null;
        threads.push(candidate);
      }
      return { threads };
    },
    "Your chats could not be read.",
  );

  return outcome.ok ? { threads: outcome.threads } : { error: outcome.error };
}

export type ThreadAnswer = { thread: ChatThreadSummary } | { error: string };

export async function newThread(workspaceId?: string): Promise<ThreadAnswer> {
  const outcome = await apiOutcome(
    () =>
      apiClient().api.agent.threads.$post(
        { json: workspaceId === undefined ? {} : { workspaceId } },
        { init: { cache: "no-store" } },
      ),
    (body) => {
      const thread = readThreadFrom(body);
      return thread === null ? null : { thread };
    },
    "A new chat could not be started.",
  );

  return outcome.ok ? { thread: outcome.thread } : { error: outcome.error };
}

export async function branchThread(input: {
  threadId: string;
  messageId: string;
  workspaceId?: string;
}): Promise<ThreadAnswer> {
  const outcome = await apiOutcome(
    () =>
      apiClient().api.agent.threads.$post(
        {
          json: {
            branchFrom: { threadId: input.threadId, messageId: input.messageId },
            ...(input.workspaceId === undefined ? {} : { workspaceId: input.workspaceId }),
          },
        },
        { init: { cache: "no-store" } },
      ),
    (body) => {
      const thread = readThreadFrom(body);
      return thread === null ? null : { thread };
    },
    "The branch could not be started.",
  );

  return outcome.ok ? { thread: outcome.thread } : { error: outcome.error };
}

export async function changeThread(
  id: string,
  action: "archive" | "restore",
): Promise<ThreadAnswer> {
  const outcome = await apiOutcome(
    () =>
      apiClient().api.agent.threads[":id"].$patch(
        { param: { id: encodeURIComponent(id) }, json: { action } },
        { init: { cache: "no-store" } },
      ),
    (body) => {
      const thread = readThreadFrom(body);
      return thread === null ? null : { thread };
    },
    "The chat could not be changed.",
  );

  return outcome.ok ? { thread: outcome.thread } : { error: outcome.error };
}

export async function renameThread(id: string, title: string): Promise<ThreadAnswer> {
  const outcome = await apiOutcome(
    () =>
      apiClient().api.agent.threads[":id"].$patch(
        {
          param: { id: encodeURIComponent(id) },
          json: { action: "rename", title },
        },
        { init: { cache: "no-store" } },
      ),
    (body) => {
      const thread = readThreadFrom(body);
      return thread === null ? null : { thread };
    },
    "The chat could not be renamed.",
  );

  return outcome.ok ? { thread: outcome.thread } : { error: outcome.error };
}

export async function removeThread(id: string): Promise<{ deleted: true } | { error: string }> {
  const outcome = await apiOutcome(
    () =>
      apiClient().api.agent.threads[":id"].$delete(
        { param: { id: encodeURIComponent(id) } },
        { init: { cache: "no-store" } },
      ),
    (body) => (isRecord(body) && body.deleted === true ? { deleted: true } : null),
    "The chat could not be deleted.",
  );

  return outcome.ok ? { deleted: true } : { error: outcome.error };
}

export async function answerApproval(
  runId: string,
  toolCallId: string,
  decision: ApprovalDecision,
): Promise<{ answered: true } | { error: string }> {
  const outcome = await apiOutcome(
    () =>
      apiClient().api.agent.approvals.decision.$post(
        { json: { ...decision, runId, toolCallId } },
        { init: { cache: "no-store" } },
      ),
    () => ({}),
    "The approval could not be answered.",
  );

  if (!outcome.ok) {
    return {
      error: outcome.status === 0 ? "The approval could not reach the server." : outcome.error,
    };
  }

  return { answered: true };
}

export async function stopAgentRun(runId: string): Promise<void> {
  await apiClient()
    .api.agent.runs[":runId"].stop.$post(
      { param: { runId: encodeURIComponent(runId) } },
      { init: { cache: "no-store" } },
    )
    .catch(() => undefined);
}

export async function fetchQueue(threadId: string): Promise<ChatQueuePayload | { error: string }> {
  const outcome = await apiOutcome(
    () =>
      apiClient().api.agent.queue.$get({ query: { threadId } }, { init: { cache: "no-store" } }),
    (body) => {
      if (!isRecord(body) || typeof body.paused !== "boolean" || !Array.isArray(body.items)) {
        return null;
      }
      const items: ChatQueueItem[] = [];
      for (const candidate of body.items) {
        if (!isChatQueueItem(candidate)) return null;
        items.push(candidate);
      }
      return { paused: body.paused, items };
    },
    "The queue could not be read.",
  );

  return outcome.ok ? { paused: outcome.paused, items: outcome.items } : { error: outcome.error };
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

type QueueRequestBody =
  | { threadId: string; action: "add"; text: string }
  | { threadId: string; action: "edit"; itemId: string; text: string }
  | { threadId: string; action: "remove"; itemId: string }
  | { threadId: string; action: "reorder"; ids: string[] }
  | { threadId: string; action: "send-now"; itemId: string }
  | { threadId: string; action: "resume" | "pause" };

async function queuePost<Answer extends Record<string, unknown>>(
  body: QueueRequestBody,
  fallback: string,
  read: (value: unknown) => Answer | null,
): Promise<Answer | { error: string }> {
  const outcome = await apiOutcome(
    () => apiClient().api.agent.queue.$post({ json: body }, { init: { cache: "no-store" } }),
    (value) => {
      const answer = read(value);
      return answer === null ? null : { answer };
    },
    fallback,
  );

  if (!outcome.ok) return { error: outcome.error };

  return outcome.answer;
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
    { threadId, action: "reorder", ids: [...ids] },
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
