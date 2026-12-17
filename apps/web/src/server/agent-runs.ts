import { randomUUID } from "node:crypto";

import {
  exhaustionMessage,
  invoke,
  readChatThread,
  readWorkspace,
  runBudgetRead,
  runReserve,
  runSettle,
} from "@v2/capabilities";
import type { RunBudget } from "@v2/capabilities";
import type { AgentRunStatus, AgentThread, ApprovalDecision, RefusalCode } from "@v2/contracts";
import {
  CHAT_EDIT_BUSY,
  CHAT_EDIT_COPIED,
  CHAT_EDIT_MISSING,
  CHAT_RETRY_REFUSED,
  chatMessageIntent,
  isAgentRunStatus,
  threadTitleFromMessage,
} from "@v2/contracts";
import { createAgentStore } from "@v2/db";
import type { AgentRun, AgentStores } from "@v2/db";

import { agentBaseUrl, agentHeaders } from "./agent-url";
import { capabilityContext } from "./capability-context";
import { databaseHandle } from "./database";
import type { SessionActor } from "./identity/types";
import { threadStoreHandle } from "./thread-gateway";

let store: AgentStores | null = null;

function agentStore(): AgentStores {
  store ??= createAgentStore(databaseHandle);
  return store;
}

type StartedRun =
  | { state: "ready" }
  | { state: "exhausted"; message: string; budget: RunBudget }
  | { state: "refused"; code: RefusalCode; message: string };

async function beginRun(session: SessionActor, runId: string): Promise<StartedRun> {
  try {
    const read = await invoke(runBudgetRead, capabilityContext(session), {});
    if (!read.ok) return { state: "refused", code: read.code, message: read.error };

    if (!read.budget.allowed) {
      await agentStore().finishRun({
        runId,
        status: "failed",
        reason: "out-of-credits",
        now: new Date(),
      });

      return {
        state: "exhausted",
        message: exhaustionMessage(read.budget),
        budget: read.budget,
      };
    }

    const reserved = await invoke(runReserve, capabilityContext(session), { runId });
    if (!reserved.ok) {
      await agentStore().finishRun({
        runId,
        status: "failed",
        reason: "out-of-credits",
        now: new Date(),
      });

      return {
        state: "exhausted",
        message: reserved.error,
        budget: { ...read.budget, allowed: false, remaining: 0 },
      };
    }

    return { state: "ready" };
  } catch (error) {
    console.error("[agent] credit reservation failed", error);
    return {
      state: "refused",
      code: "unavailable",
      message: "The credits could not be reserved. Nothing was charged; try again.",
    };
  }
}

async function settleRunCredits(session: SessionActor, runId: string): Promise<void> {
  try {
    const run = await agentStore().getRun(runId);
    if (run === null) return;
    if (run.status === "running" || run.status === "awaiting_approval") return;

    await invoke(runSettle, capabilityContext(session), {
      runId,
      inputTokens: run.inputTokens,
      outputTokens: run.outputTokens,
    });
  } catch (error) {
    console.error("[agent] credit settlement failed", error);
  }
}

function settleOnEnd(
  body: ReadableStream<Uint8Array>,
  done: () => Promise<void>,
  cancelled: () => Promise<void> = done,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await reader.read();

      if (next.done) {
        controller.close();
        await done();
        return;
      }

      controller.enqueue(next.value);
    },
    cancel(reason) {
      void reader.cancel(reason);
      void cancelled();
    },
  });
}

export type OpenTurn =
  | { state: "opened"; runId: string; retry?: true }
  | { state: "existing"; runId: string; status: AgentRunStatus }
  | { state: "busy" }
  | { state: "exhausted"; message: string; budget: RunBudget }
  | { state: "refused"; code: RefusalCode; message: string };

function textOfMessage(message: { parts: { type: string; text?: string }[] }): string {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text ?? "")
    .join("");
}

async function rewindTranscript(
  conversationId: string,
  messageId: string,
): Promise<{ state: "ok" } | { state: "refused"; code: RefusalCode; message: string }> {
  let response: Response;

  try {
    response = await fetch(
      `${agentBaseUrl()}/threads/${encodeURIComponent(conversationId)}/rewind`,
      {
        method: "POST",
        headers: agentHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ messageId }),
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      },
    );
  } catch {
    return {
      state: "refused",
      code: "unavailable",
      message: "The agent service is not answering, so the prompt was not edited.",
    };
  }

  if (response.ok) return { state: "ok" };

  const body: unknown = await response.json().catch(() => null);
  const code =
    typeof body === "object" && body !== null && "code" in body && typeof body.code === "string"
      ? body.code
      : null;

  if (code === "copied") {
    return { state: "refused", code: "conflict", message: CHAT_EDIT_COPIED };
  }

  if (code === "busy") {
    return { state: "refused", code: "conflict", message: CHAT_EDIT_BUSY };
  }

  if (response.status === 404) {
    return { state: "refused", code: "not-found", message: CHAT_EDIT_MISSING };
  }

  if (response.status === 400) {
    return { state: "refused", code: "invalid-input", message: "Only a prompt can be edited." };
  }

  return {
    state: "refused",
    code: "unavailable",
    message: "The prompt was not edited. Nothing changed; try again.",
  };
}

export async function openTurn(input: {
  session: SessionActor;
  threadId: string;
  workspaceId: string | null;
  messageId: string;
  text: string;
  editMessageId?: string | null;
  retry?: boolean;
  headers?: Headers;
}): Promise<OpenTurn> {
  const context = capabilityContext(input.session, input.headers);

  const thread = await invoke(readChatThread, context, { threadId: input.threadId });

  if (!thread.ok) {
    return { state: "refused", code: thread.code, message: thread.error };
  }

  const contextWorkspaceId = thread.thread.context?.workspaceId ?? null;
  const workspaceId = input.workspaceId ?? contextWorkspaceId;

  if (workspaceId !== null) {
    const workspace = await invoke(readWorkspace, context, { workspaceId });

    if (!workspace.ok) {
      return { state: "refused", code: workspace.code, message: workspace.error };
    }
  }

  const latest = await agentStore().latestRunForConversation(
    input.threadId,
    input.session.actor.memberId,
  );

  async function reopenFailedPrompt(): Promise<AgentRun | "busy" | null> {
    if (input.editMessageId === undefined || input.editMessageId === null) return null;

    try {
      return await agentStore().reopenFailedRun({
        conversationId: input.threadId,
        messageId: input.editMessageId,
        memberId: input.session.actor.memberId,
        now: new Date(),
      });
    } catch {
      return "busy";
    }
  }

  if (input.editMessageId !== undefined && input.editMessageId !== null) {
    const transcript = await readThread(input.threadId, input.session.actor.memberId);
    if (transcript.state === "unavailable") {
      return { state: "refused", code: "unavailable", message: transcript.message };
    }
    if (transcript.state === "refused") {
      return { state: "refused", code: transcript.code, message: transcript.message };
    }

    const messages = transcript.thread.messages;
    const targetIndex = messages.findIndex((message) => message.id === input.editMessageId);
    const target = messages[targetIndex];

    if (target === undefined) {
      return {
        state: "refused",
        code: "not-found",
        message:
          input.retry === true ? "That reply is no longer part of this chat." : CHAT_EDIT_MISSING,
      };
    }

    const forkMessageId = thread.thread.branchedFrom?.messageId ?? null;
    const forkIndex =
      forkMessageId === null ? -1 : messages.findIndex((message) => message.id === forkMessageId);

    if (forkIndex !== -1 && targetIndex <= forkIndex) {
      return { state: "refused", code: "conflict", message: CHAT_EDIT_COPIED };
    }

    if (target.role !== "user") {
      return { state: "refused", code: "invalid-input", message: "Only a prompt can be edited." };
    }

    const targetText = textOfMessage(target);
    const isNewest = latest?.messageId === input.editMessageId;

    if (input.retry === true) {
      if (!isNewest || latest?.status !== "failed" || targetText.trim() !== input.text.trim()) {
        return { state: "refused", code: "conflict", message: CHAT_RETRY_REFUSED };
      }

      const reopened = await reopenFailedPrompt();

      if (reopened === null) {
        return { state: "refused", code: "conflict", message: CHAT_RETRY_REFUSED };
      }

      if (reopened === "busy") return { state: "busy" };

      const started = await beginRun(input.session, reopened.id);
      if (started.state !== "ready") return started;

      await threadStoreHandle()
        .touch(input.threadId)
        .catch(() => undefined);

      return { state: "opened", runId: reopened.id, retry: true };
    }

    const intent = chatMessageIntent({
      text: input.text,
      target: { text: targetText },
      isNewest,
      runStatus: latest?.status ?? null,
    });

    if (intent === "retry") {
      const reopened = await reopenFailedPrompt();

      if (reopened === "busy") return { state: "busy" };

      if (reopened !== null) {
        const started = await beginRun(input.session, reopened.id);
        if (started.state !== "ready") return started;

        await threadStoreHandle()
          .touch(input.threadId)
          .catch(() => undefined);

        return { state: "opened", runId: reopened.id, retry: true };
      }
    }

    const rewound = await rewindTranscript(input.threadId, input.editMessageId);
    if (rewound.state === "refused") {
      return { state: "refused", code: rewound.code, message: rewound.message };
    }
  }

  const firstTurn = latest === null;

  const opened = await openRun({
    conversationId: input.threadId,
    messageId: input.messageId,
    workspaceId,
    session: input.session,
  });

  if (opened.state === "opened") {
    const started = await beginRun(input.session, opened.runId);
    if (started.state !== "ready") return started;

    await threadStoreHandle()
      .touch(input.threadId)
      .catch(() => undefined);

    if (firstTurn) {
      await threadStoreHandle()
        .nameFromFirstMessage(input.threadId, threadTitleFromMessage(input.text))
        .catch(() => undefined);
    }

    return opened;
  }

  return opened;
}

async function openRun(input: {
  conversationId: string;
  messageId: string;
  workspaceId: string | null;
  session: SessionActor;
}): Promise<OpenTurn> {
  const opened = await agentStore().openRun(
    {
      id: randomUUID(),
      conversationId: input.conversationId,
      messageId: input.messageId,
      workspaceId: input.workspaceId,
      memberId: input.session.actor.memberId,
      requestedByUserId: input.session.actor.userId,
    },
    new Date(),
  );

  if (opened.state === "busy") return { state: "busy" };

  return opened.state === "opened"
    ? { state: "opened", runId: opened.run.id }
    : { state: "existing", runId: opened.run.id, status: opened.run.status };
}

export type ThreadOutcome =
  | { state: "ready"; thread: AgentThread }
  | { state: "refused"; code: RefusalCode; message: string }
  | { state: "unavailable"; message: string };

export async function loadThread(session: SessionActor, threadId: string): Promise<ThreadOutcome> {
  const thread = await invoke(readChatThread, capabilityContext(session), { threadId });

  if (!thread.ok) {
    return { state: "refused", code: thread.code, message: thread.error };
  }

  return readThread(threadId, session.actor.memberId);
}

export async function forwardTurn(
  runId: string,
  text: string,
  retry = false,
  session?: SessionActor,
): Promise<Response> {
  let upstream: Response;
  try {
    upstream = await fetch(`${agentBaseUrl()}/turns`, {
      method: "POST",
      headers: agentHeaders({ "content-type": "application/json" }),
      body: JSON.stringify(retry ? { runId, text, retry: true } : { runId, text }),
      cache: "no-store",
    });
  } catch {
    return Response.json(
      { error: "The agent service is not answering. Try again in a moment." },
      { status: 502 },
    );
  }

  if (upstream.ok && upstream.body !== null) {
    const marker = upstream.headers.get("x-vercel-ai-ui-message-stream");
    const body =
      session === undefined
        ? upstream.body
        : settleOnEnd(
            upstream.body,
            () => settleRunCredits(session, runId),
            async () => {
              await stopAgentService(runId);
              await settleRunCredits(session, runId);
            },
          );

    return new Response(body, {
      status: 200,
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-store, no-transform",
        "x-agent-run-id": runId,
        ...(marker === null ? {} : { "x-vercel-ai-ui-message-stream": marker }),
      },
    });
  }

  if (session !== undefined) await settleRunCredits(session, runId);

  const failure = (await upstream.json().catch(() => ({
    error: "The agent service refused the turn.",
  }))) as unknown;

  return Response.json(failure, { status: upstream.status });
}

async function readThread(conversationId: string, memberId: string): Promise<ThreadOutcome> {
  const latest = await agentStore().latestRunForConversation(conversationId, memberId);

  try {
    const response = await fetch(
      `${agentBaseUrl()}/threads/${encodeURIComponent(conversationId)}`,
      { headers: agentHeaders(), cache: "no-store", signal: AbortSignal.timeout(3_000) },
    );

    if (!response.ok) {
      return { state: "unavailable", message: "The agent service did not answer." };
    }

    const thread = (await response.json()) as AgentThread;

    return {
      state: "ready",
      thread: { ...thread, runId: thread.runId ?? latest?.id ?? null },
    };
  } catch {
    return { state: "unavailable", message: "The agent service is not running." };
  }
}

function ownedBy(run: AgentRun, session: SessionActor): boolean {
  return run.memberId === session.actor.memberId;
}

export type ApprovalAnswer =
  | { state: "answered"; runStatus: AgentRunStatus }
  | { state: "refused"; httpStatus: number; message: string };

export async function decideApproval(
  session: SessionActor,
  parked: { runId: string; toolCallId: string },
  decision: ApprovalDecision,
): Promise<ApprovalAnswer> {
  let response: Response;
  try {
    response = await fetch(`${agentBaseUrl()}/approvals/decision`, {
      method: "POST",
      headers: agentHeaders({ "content-type": "application/json" }),
      body: JSON.stringify({
        ...decision,
        runId: parked.runId,
        toolCallId: parked.toolCallId,
        decidedByUserId: session.actor.userId,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    return {
      state: "refused",
      httpStatus: 502,
      message: "The agent service is not answering. Try again in a moment.",
    };
  }

  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    return {
      state: "refused",
      httpStatus: response.status,
      message:
        typeof body === "object" &&
        body !== null &&
        "error" in body &&
        typeof body.error === "string"
          ? body.error
          : "This approval could not be answered.",
    };
  }

  const status =
    typeof body === "object" && body !== null && "status" in body ? body.status : undefined;

  if (!isAgentRunStatus(status)) {
    return {
      state: "refused",
      httpStatus: 502,
      message: "The agent service answered the approval without a run status.",
    };
  }

  return { state: "answered", runStatus: status };
}

async function stopAgentService(runId: string): Promise<AgentRunStatus | null> {
  try {
    const response = await fetch(`${agentBaseUrl()}/runs/${encodeURIComponent(runId)}/stop`, {
      method: "POST",
      headers: agentHeaders(),
      cache: "no-store",
      signal: AbortSignal.timeout(3_000),
    });

    if (!response.ok) return null;

    const body = (await response.json()) as { status?: AgentRunStatus };
    return body.status ?? "stopped";
  } catch (error) {
    console.error("[agent] stop request failed", error);
    return null;
  }
}

export async function stopRun(
  session: SessionActor,
  runId: string,
): Promise<AgentRunStatus | null> {
  const run = await agentStore().getRun(runId);
  if (run === null || !ownedBy(run, session)) return null;

  const stopped = await stopAgentService(runId);
  await settleRunCredits(session, runId);
  return stopped ?? run.status;
}
