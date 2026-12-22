import { refusalHttp } from "@v2/http/app";

import {
  archiveThread,
  deleteThread,
  renameThread,
  restoreThread,
} from "@/src/server/chat-threads";
import { requireActor } from "@/src/server/identity/actor";

const NO_STORE = { "cache-control": "no-store" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to change your chats." }, { status: 401 });
  }

  const { id } = await params;
  const body: unknown = await request.json().catch(() => null);
  const action = isRecord(body) && typeof body.action === "string" ? body.action : "";

  if (action === "rename") {
    const title = isRecord(body) && typeof body.title === "string" ? body.title : "";

    const outcome = await renameThread(session, id, title);
    if (outcome.state === "refused") {
      const reply = refusalHttp({ code: outcome.code, error: outcome.message });
      return Response.json(reply.body, { status: reply.status, headers: NO_STORE });
    }

    return Response.json(outcome.value, { headers: NO_STORE });
  }

  if (action === "archive" || action === "restore") {
    const outcome =
      action === "archive" ? await archiveThread(session, id) : await restoreThread(session, id);

    if (outcome.state === "refused") {
      const reply = refusalHttp({ code: outcome.code, error: outcome.message });
      return Response.json(reply.body, { status: reply.status, headers: NO_STORE });
    }

    return Response.json(outcome.value, { headers: NO_STORE });
  }

  return Response.json({ error: "Name one action: rename, archive or restore." }, { status: 400 });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to delete your chats." }, { status: 401 });
  }

  const { id } = await params;
  const outcome = await deleteThread(session, id);

  if (outcome.state === "refused") {
    const reply = refusalHttp({ code: outcome.code, error: outcome.message });
    return Response.json(reply.body, { status: reply.status, headers: NO_STORE });
  }

  return Response.json(outcome.value, { headers: NO_STORE });
}
