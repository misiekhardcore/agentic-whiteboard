import { agentBaseUrl, openTurn } from "@/src/server/agent-runs";
import { requireActor } from "@/src/server/identity/actor";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * One posted message, keyed by its identity. The app opens the run row (a
 * resend is the same turn), then proxies the agent's AI SDK UI message stream.
 * The browser never learns the agent's address, and the actor comes from the
 * session.
 */
export async function POST(request: Request): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to talk to the agent." }, { status: 401 });
  }

  const body: unknown = await request.json().catch(() => null);
  if (
    !isRecord(body) ||
    typeof body.workspaceId !== "string" ||
    typeof body.messageId !== "string" ||
    typeof body.text !== "string"
  ) {
    return Response.json(
      { error: "A turn needs a workspace, a message id and text." },
      { status: 400 },
    );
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
    workspaceId: body.workspaceId,
    messageId: body.messageId,
  });

  if (opened.state === "refused") {
    return Response.json(
      { code: opened.code, error: opened.message },
      { status: opened.code === "not-found" ? 404 : 403 },
    );
  }

  if (opened.state === "busy") {
    return Response.json(
      { status: "running", error: "This workspace's agent is already running." },
      { status: 409 },
    );
  }

  if (opened.state === "existing") {
    return Response.json({ runId: opened.runId, status: opened.status });
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${agentBaseUrl()}/turns`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ runId: opened.runId, text }),
      cache: "no-store",
    });
  } catch {
    return Response.json(
      { error: "The agent service is not answering. Try again in a moment." },
      { status: 502 },
    );
  }

  if (upstream.ok && upstream.body !== null) {
    // The browser's chat transport only parses an AI SDK UI message stream when
    // it carries the stream's own marker; rebuilding the headers without it
    // turns a good answer into an unreadable one.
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
