import { refusalHttp } from "@v2/http/app";

import { forwardTurn, openTurn } from "@/src/server/agent-runs";
import { requireActor } from "@/src/server/identity/actor";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to talk to the agent." }, { status: 401 });
  }

  const body: unknown = await request.json().catch(() => null);
  if (
    !isRecord(body) ||
    typeof body.threadId !== "string" ||
    typeof body.messageId !== "string" ||
    typeof body.text !== "string"
  ) {
    return Response.json(
      { error: "A turn needs a thread, a message id and text." },
      { status: 400 },
    );
  }

  const workspaceId = body.workspaceId === undefined ? null : body.workspaceId;
  if (workspaceId !== null && typeof workspaceId !== "string") {
    return Response.json({ error: "A workspace is named by its id." }, { status: 400 });
  }

  const editMessageId = body.editMessageId === undefined ? null : body.editMessageId;
  if (editMessageId !== null && typeof editMessageId !== "string") {
    return Response.json(
      { error: "An edited turn names the message it replaces." },
      { status: 400 },
    );
  }

  const retry = body.retry === undefined ? false : body.retry;
  if (typeof retry !== "boolean") {
    return Response.json({ error: "A retry is a yes or a no." }, { status: 400 });
  }

  const text = body.text.trim();
  if (text.length === 0 || text.length > 32_000) {
    return Response.json(
      { error: "The message must be between 1 and 32000 characters." },
      { status: 400 },
    );
  }

  const opened = await openTurn({
    session,
    threadId: body.threadId,
    workspaceId,
    messageId: body.messageId,
    text,
    editMessageId,
    retry,
    headers: request.headers,
  });

  if (opened.state === "refused") {
    const reply = refusalHttp({ code: opened.code, error: opened.message });
    return Response.json(reply.body, { status: reply.status });
  }

  if (opened.state === "exhausted") {
    return Response.json(
      { code: "out-of-credits", error: opened.message, budget: opened.budget },
      { status: 402 },
    );
  }

  if (opened.state === "busy") {
    return Response.json(
      { status: "running", error: "The agent is already running in this conversation." },
      { status: 409 },
    );
  }

  if (opened.state === "existing") {
    return Response.json({ runId: opened.runId, status: opened.status });
  }

  return forwardTurn(opened.runId, text, opened.retry === true, session);
}
