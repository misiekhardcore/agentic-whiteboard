import type { AgentAppType } from "@v2/agent/app-type";
import type { AgentRunStatus, AgentThread, ApprovalDecision, Outcome } from "@v2/contracts";
import { isAgentRunStatus, readAgentThread as readThreadBody } from "@v2/contracts";
import { createClient, parseHttpError } from "@v2/http/client";
import type { HttpFailure, HttpFailureDetail } from "@v2/http/client";

import { agentBaseUrl, agentServiceSecret } from "./agent-url";

type ClientOptions = {
  timeoutMs?: number;
};

function agentClient(options: ClientOptions = {}) {
  return createClient<AgentAppType>(agentBaseUrl(), {
    bearer: agentServiceSecret,
    timeoutMs: options.timeoutMs,
  });
}

export type AgentDone = { ok: true } | HttpFailure;

export async function rewindThread(threadId: string, messageId: string): Promise<AgentDone> {
  const response = await agentClient({ timeoutMs: 10_000 }).threads[":threadId"].rewind.$post({
    param: { threadId },
    json: { messageId },
  });

  if (!response.ok) return parseHttpError(response);

  return { ok: true };
}

export async function readAgentThread(
  conversationId: string,
): Promise<Outcome<{ thread: AgentThread }, HttpFailureDetail>> {
  const response = await agentClient({ timeoutMs: 3_000 }).threads[":conversationId"].$get(
    { param: { conversationId } },
    { init: { cache: "no-store" } },
  );

  if (!response.ok) return parseHttpError(response);

  const thread = readThreadBody(await response.json());
  if (thread === null) {
    return {
      ok: false,
      status: 502,
      error: "The agent service answered without a conversation.",
    };
  }

  return { ok: true, thread };
}

export async function answerApproval(
  input: { runId: string; toolCallId: string; decidedByUserId: string } & ApprovalDecision,
): Promise<Outcome<{ status: AgentRunStatus }, HttpFailureDetail>> {
  const response = await agentClient({ timeoutMs: 60_000 }).approvals.decision.$post(
    { json: input },
    { init: { cache: "no-store" } },
  );

  if (!response.ok) {
    return parseHttpError(response, "This approval could not be answered.");
  }

  const body: unknown = await response.json();
  const status =
    typeof body === "object" && body !== null && "status" in body ? body.status : undefined;

  if (!isAgentRunStatus(status)) {
    return {
      ok: false,
      status: 502,
      error: "The agent service answered the approval without a run status.",
    };
  }

  return { ok: true, status };
}

export async function stopAgentRun(
  runId: string,
): Promise<Outcome<{ status: AgentRunStatus }, HttpFailureDetail>> {
  const response = await agentClient({ timeoutMs: 3_000 }).runs[":runId"].stop.$post(
    { param: { runId } },
    { init: { cache: "no-store" } },
  );

  if (!response.ok) return parseHttpError(response);

  const body: unknown = await response.json();
  const status =
    typeof body === "object" && body !== null && "status" in body ? body.status : undefined;

  return { ok: true, status: isAgentRunStatus(status) ? status : "stopped" };
}

export function streamAgentTurn(input: {
  runId: string;
  text: string;
  retry?: boolean;
}): Promise<Response> {
  return agentClient().turns.$post(
    { json: { runId: input.runId, text: input.text, retry: input.retry } },
    { init: { cache: "no-store" } },
  );
}

export async function forkThread(input: {
  newThreadId: string;
  sourceThreadId: string;
  messageId: string;
}): Promise<Outcome<{ title: string }, HttpFailureDetail>> {
  const response = await agentClient({ timeoutMs: 10_000 }).threads[":threadId"].fork.$post(
    {
      param: { threadId: input.newThreadId },
      json: { sourceThreadId: input.sourceThreadId, messageId: input.messageId },
    },
    { init: { cache: "no-store" } },
  );

  if (!response.ok) return parseHttpError(response);

  const body: unknown = await response.json();
  const title =
    typeof body === "object" && body !== null && "title" in body ? body.title : undefined;

  return { ok: true, title: typeof title === "string" ? title : "New chat" };
}

export async function deleteAgentThread(threadId: string): Promise<AgentDone> {
  const response = await agentClient({ timeoutMs: 5_000 }).threads[":conversationId"].$delete(
    { param: { conversationId: threadId } },
    { init: { cache: "no-store" } },
  );

  if (!response.ok) return parseHttpError(response);

  return { ok: true };
}

export async function readAgentServiceHealth(options: {
  baseUrl: string;
  fetch: typeof fetch;
}): Promise<{ status: "up"; service: string } | { status: "down"; detail: string }> {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");

  try {
    const response = await createClient<AgentAppType>(baseUrl, {
      bearer: agentServiceSecret,
      fetch: options.fetch,
      timeoutMs: 1_000,
    }).health.$get(undefined, { init: { cache: "no-store" } });

    if (!response.ok) return { status: "down", detail: `HTTP ${response.status}` };

    const body = await response.json();
    return { status: "up", service: body.service };
  } catch {
    return { status: "down", detail: "unreachable" };
  }
}
