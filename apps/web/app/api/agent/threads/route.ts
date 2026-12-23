import { refusalHttp } from "@v2/http/app";

import { branchThread, createThread, listThreads } from "@/src/server/chat-threads";
import { requireActor } from "@/src/server/identity/actor";

const NO_STORE = { "cache-control": "no-store" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function GET(request: Request): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to read your chats." }, { status: 401 });
  }

  const url = new URL(request.url);
  const archived = url.searchParams.get("archived") === "1";
  const cursor = url.searchParams.get("cursor") ?? undefined;
  const limit = Number(url.searchParams.get("limit") ?? Number.NaN);

  const outcome = await listThreads(session, {
    includeArchived: archived,
    cursor,
    limit: Number.isNaN(limit) ? undefined : limit,
  });

  if (outcome.state === "refused") {
    const reply = refusalHttp({ code: outcome.code, error: outcome.message });
    return Response.json(reply.body, { status: reply.status, headers: NO_STORE });
  }

  return Response.json(outcome.value, { headers: NO_STORE });
}

export async function POST(request: Request): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to start a chat." }, { status: 401 });
  }

  const body: unknown = await request.json().catch(() => null);
  const workspaceId =
    isRecord(body) && typeof body.workspaceId === "string" ? body.workspaceId : null;

  const branchFrom = isRecord(body) ? body.branchFrom : undefined;
  if (branchFrom !== undefined) {
    if (
      !isRecord(branchFrom) ||
      typeof branchFrom.threadId !== "string" ||
      typeof branchFrom.messageId !== "string"
    ) {
      return Response.json(
        { error: "A branch needs the chat and the message it starts at." },
        { status: 400, headers: NO_STORE },
      );
    }

    const branched = await branchThread(session, {
      threadId: branchFrom.threadId,
      messageId: branchFrom.messageId,
      workspaceId,
    });

    if (branched.state === "refused") {
      const reply = refusalHttp({ code: branched.code, error: branched.message });
      return Response.json(reply.body, { status: reply.status, headers: NO_STORE });
    }

    return Response.json(branched.value, { headers: NO_STORE });
  }

  const outcome = await createThread(session, workspaceId);

  if (outcome.state === "refused") {
    const reply = refusalHttp({ code: outcome.code, error: outcome.message });
    return Response.json(reply.body, { status: reply.status, headers: NO_STORE });
  }

  return Response.json(outcome.value, { headers: NO_STORE });
}
