import type { AgentAppType } from "@v2/agent/app-type";
import type { AgentRunStatus, AgentThread, ApprovalDecision, Outcome } from "@v2/contracts";
import { isAgentRunStatus } from "@v2/contracts";
import { createClient, parseHttpError } from "@v2/http/client";
import type { HttpFailure, HttpFailureDetail } from "@v2/http/client";

import { agentBaseUrl, agentServiceSecret } from "./agent-url";

type ClientOptions = {
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
};

function agentClient(options: ClientOptions = {}) {
  const baseUrl = (options.baseUrl ?? agentBaseUrl()).replace(/\/+$/, "");

  return createClient<AgentAppType>(baseUrl, {
    bearer: agentServiceSecret,
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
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

  const thread = (await response.json()) as AgentThread;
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

  const body = (await response.json()) as { status?: AgentRunStatus };
  return { ok: true, status: body.status ?? "stopped" };
}

export function streamAgentTurn(input: {
  runId: string;
  text: string;
  retry?: boolean;
}): Promise<Response> {
  const body =
    input.retry === true
      ? { runId: input.runId, text: input.text, retry: true }
      : { runId: input.runId, text: input.text };

  return agentClient().turns.$post({ json: body }, { init: { cache: "no-store" } });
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

  const body = (await response.json()) as { title?: string };
  return { ok: true, title: body.title ?? "New chat" };
}

export async function deleteAgentThread(threadId: string): Promise<AgentDone> {
  const response = await agentClient({ timeoutMs: 5_000 }).threads[":conversationId"].$delete(
    { param: { conversationId: threadId } },
    { init: { cache: "no-store" } },
  );

  if (!response.ok) return parseHttpError(response);

  return { ok: true };
}

export async function readAgentServiceHealth(
  options: { baseUrl?: string; fetch?: typeof fetch } = {},
): Promise<{ status: "up"; service: string } | { status: "down"; detail: string }> {
  try {
    const response = await agentClient({
      ...(options.baseUrl === undefined ? {} : { baseUrl: options.baseUrl }),
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      timeoutMs: 1_000,
    }).health.$get(undefined, { init: { cache: "no-store" } });

    if (!response.ok) return { status: "down", detail: `HTTP ${response.status}` };

    const body: unknown = await response.json();
    const service =
      typeof body === "object" &&
      body !== null &&
      "service" in body &&
      typeof body.service === "string"
        ? body.service
        : "agent";

    return { status: "up", service };
  } catch {
    return { status: "down", detail: "unreachable" };
  }
}
