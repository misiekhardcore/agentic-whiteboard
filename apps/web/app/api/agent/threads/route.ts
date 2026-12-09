import { createThread, listThreads } from "@/src/server/chat-threads";
import { requireActor } from "@/src/server/identity/actor";
import { statusOf } from "@/src/server/refusal-status";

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
  const limitParam = url.searchParams.get("limit");
  const limit = limitParam === null ? undefined : Number(limitParam);

  const outcome = await listThreads(session, {
    includeArchived: archived,
    ...(cursor === undefined ? {} : { cursor }),
    ...(limit === undefined || Number.isNaN(limit) ? {} : { limit }),
  });

  if (outcome.state === "refused") {
    return Response.json(
      { code: outcome.code, error: outcome.message },
      { status: statusOf(outcome.code), headers: NO_STORE },
    );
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

  const outcome = await createThread(session, workspaceId);

  if (outcome.state === "refused") {
    return Response.json(
      { code: outcome.code, error: outcome.message },
      { status: statusOf(outcome.code), headers: NO_STORE },
    );
  }

  return Response.json(outcome.value, { headers: NO_STORE });
}
