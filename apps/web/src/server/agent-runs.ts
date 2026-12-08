import { randomUUID } from "node:crypto";

import { invoke, readWorkspace } from "@v2/capabilities";
import type { AgentRunStatus, AgentThread, ApprovalDecision, RefusalCode } from "@v2/contracts";
import { isAgentRunStatus } from "@v2/contracts";
import { createAgentStore } from "@v2/db";
import type { AgentRun, AgentStores } from "@v2/db";

import { databaseHandle } from "./database";
import { getDependencies } from "./dependencies";
import type { SessionActor } from "./identity/types";

const DEFAULT_AGENT_URL = process.env.AGENT_URL_DEFAULT ?? "http://127.0.0.1:3002";

let store: AgentStores | null = null;

function agentStore(): AgentStores {
  store ??= createAgentStore(databaseHandle);
  return store;
}

export function agentBaseUrl(): string {
  const url = process.env.AGENT_URL;
  return url === undefined || url.length === 0 ? DEFAULT_AGENT_URL : url.replace(/\/+$/, "");
}

export function conversationFor(workspaceId: string, userId: string): string {
  return `workspace:${workspaceId}:user:${userId}`;
}

export function dashboardConversationFor(userId: string): string {
  return `dashboard:user:${userId}`;
}

export type OpenTurn =
  | { state: "opened"; runId: string }
  | { state: "existing"; runId: string; status: AgentRunStatus }
  | { state: "busy" }
  | { state: "refused"; code: RefusalCode; message: string };

export async function openTurn(input: {
  session: SessionActor;
  workspaceId: string;
  messageId: string;
}): Promise<OpenTurn> {
  const workspace = await invoke(
    readWorkspace,
    { actor: input.session.actor, ...getDependencies() },
    { workspaceId: input.workspaceId },
  );

  if (!workspace.ok) {
    return { state: "refused", code: workspace.code, message: workspace.error };
  }

  return openRun({
    conversationId: conversationFor(input.workspaceId, input.session.actor.userId),
    messageId: input.messageId,
    workspaceId: input.workspaceId,
    session: input.session,
  });
}

export async function openDashboardTurn(input: {
  session: SessionActor;
  messageId: string;
}): Promise<OpenTurn> {
  return openRun({
    conversationId: dashboardConversationFor(input.session.actor.userId),
    messageId: input.messageId,
    workspaceId: null,
    session: input.session,
  });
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
      accountId: input.session.actor.accountId,
      requestedByUserId: input.session.actor.userId,
    },
    new Date(),
  );

  if (opened.state === "busy") return { state: "busy" };

  return opened.state === "opened"
    ? { state: "opened", runId: opened.run.id }
    : { state: "existing", runId: opened.run.id, status: opened.run.status };
}

async function readableWorkspace(session: SessionActor, workspaceId: string): Promise<boolean> {
  const workspace = await invoke(
    readWorkspace,
    { actor: session.actor, ...getDependencies() },
    { workspaceId },
  );

  return workspace.ok;
}

export type ThreadOutcome =
  | { state: "ready"; thread: AgentThread }
  | { state: "refused" }
  | { state: "unavailable"; message: string };

export async function loadThread(
  session: SessionActor,
  workspaceId: string,
): Promise<ThreadOutcome> {
  if (!(await readableWorkspace(session, workspaceId))) return { state: "refused" };

  return readThread(conversationFor(workspaceId, session.actor.userId), session.actor.accountId);
}

export async function loadDashboardThread(session: SessionActor): Promise<ThreadOutcome> {
  return readThread(dashboardConversationFor(session.actor.userId), session.actor.accountId);
}

export async function forwardTurn(runId: string, text: string): Promise<Response> {
  let upstream: Response;
  try {
    upstream = await fetch(`${agentBaseUrl()}/turns`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ runId, text }),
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

    return new Response(upstream.body, {
      status: 200,
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-store, no-transform",
        ...(marker === null ? {} : { "x-vercel-ai-ui-message-stream": marker }),
      },
    });
  }

  const failure = (await upstream.json().catch(() => ({
    error: "The agent service refused the turn.",
  }))) as unknown;

  return Response.json(failure, { status: upstream.status });
}

async function readThread(conversationId: string, accountId: string): Promise<ThreadOutcome> {
  const latest = await agentStore().latestRunForConversation(conversationId, accountId);

  try {
    const response = await fetch(
      `${agentBaseUrl()}/threads/${encodeURIComponent(conversationId)}`,
      { cache: "no-store", signal: AbortSignal.timeout(3_000) },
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
  return (
    run.accountId === session.actor.accountId && run.requestedByUserId === session.actor.userId
  );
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
      headers: { "content-type": "application/json" },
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

export async function stopRun(
  session: SessionActor,
  runId: string,
): Promise<AgentRunStatus | null> {
  const run = await agentStore().getRun(runId);
  if (run === null || !ownedBy(run, session)) return null;

  try {
    const response = await fetch(`${agentBaseUrl()}/runs/${encodeURIComponent(runId)}/stop`, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(3_000),
    });

    if (response.ok) {
      const body = (await response.json()) as { status?: AgentRunStatus };
      return body.status ?? "stopped";
    }
  } catch (error) {
    console.error("[agent] stop request failed", error);
  }

  return run.status;
}
