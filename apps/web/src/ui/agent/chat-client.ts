import type { RunBudget } from "@v2/capabilities";
import {
  readAgentThread,
  type AgentApprovalView,
  type AgentThread,
  type ApprovalDecision,
  type ChatThreadSummary,
} from "@v2/contracts";

const AGENT_THREAD_URL = "/api/agent/thread";

const AGENT_THREADS_URL = "/api/agent/threads";

export const AGENT_TURNS_URL = "/api/agent/turns";

export type RunBudgetPayload = { budget: RunBudget; message: string | null };

export async function fetchRunBudget(): Promise<RunBudgetPayload | { error: string }> {
  try {
    const response = await fetch("/api/agent/budget", { cache: "no-store" });

    if (!response.ok) {
      return { error: await errorFrom(response, "Your credits could not be read.") };
    }

    return (await response.json()) as RunBudgetPayload;
  } catch {
    return { error: "Your credits could not be read." };
  }
}

async function errorFrom(response: Response, fallback: string): Promise<string> {
  const body = (await response.json().catch(() => ({}))) as { error?: unknown };
  return typeof body.error === "string" ? body.error : fallback;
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

    if (thread.state === "unsupported-version") return { error: thread.message };
    if (thread.state === "unreadable") return { error: "The conversation could not be read." };

    return thread.thread;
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

    const body = (await response.json()) as { threads?: unknown };
    if (!Array.isArray(body.threads)) return { error: "Your chats could not be read." };

    return { threads: body.threads as ChatThreadSummary[] };
  } catch {
    return { error: "Your chats could not be read." };
  }
}

export type ThreadAnswer = { thread: ChatThreadSummary } | { error: string };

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

    return (await response.json()) as ThreadAnswer;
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

    return (await response.json()) as ThreadAnswer;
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

    return (await response.json()) as ThreadAnswer;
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

    return (await response.json()) as ThreadAnswer;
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

    return (await response.json()) as { deleted: true };
  } catch {
    return { error: "The chat could not be deleted." };
  }
}

export async function answerApproval(
  approval: AgentApprovalView,
  decision: ApprovalDecision,
): Promise<{ answered: true } | { error: string }> {
  try {
    const response = await fetch("/api/agent/approvals/decision", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...decision,
        runId: approval.runId,
        toolCallId: approval.toolCallId,
      }),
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
