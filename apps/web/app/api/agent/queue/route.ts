import { refusalHttp } from "@v2/http/app";

import {
  addQueueItem,
  editQueueItem,
  listQueue,
  pauseQueue,
  removeQueueItem,
  reorderQueue,
  resumeQueue,
  sendQueueItemNow,
} from "@/src/server/chat-queue";
import type { QueueOutcome } from "@/src/server/chat-queue";
import { requireActor } from "@/src/server/identity/actor";

const NO_STORE = { "cache-control": "no-store" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function respond<Value>(outcome: QueueOutcome<Value>): Response {
  if (outcome.state === "refused") {
    const reply = refusalHttp({ code: outcome.code, error: outcome.message });
    return Response.json(reply.body, { status: reply.status, headers: NO_STORE });
  }

  return Response.json(outcome.value, { headers: NO_STORE });
}

export async function GET(request: Request): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to read your queued prompts." }, { status: 401 });
  }

  const threadId = new URL(request.url).searchParams.get("threadId");
  if (threadId === null || threadId.length === 0) {
    return Response.json({ error: "A chat is named by its id." }, { status: 400 });
  }

  return respond(await listQueue(session, threadId));
}

export async function POST(request: Request): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to change your queued prompts." }, { status: 401 });
  }

  const body: unknown = await request.json().catch(() => null);
  if (!isRecord(body) || typeof body.threadId !== "string" || typeof body.action !== "string") {
    return Response.json({ error: "A queue change names a chat and one action." }, { status: 400 });
  }

  const threadId = body.threadId;

  switch (body.action) {
    case "add": {
      if (typeof body.text !== "string") {
        return Response.json({ error: "A queued prompt needs its text." }, { status: 400 });
      }
      return respond(await addQueueItem(session, threadId, body.text));
    }

    case "edit": {
      if (typeof body.itemId !== "string" || typeof body.text !== "string") {
        return Response.json(
          { error: "Editing a queued prompt names it and its new text." },
          { status: 400 },
        );
      }
      return respond(
        await editQueueItem(session, {
          threadId,
          itemId: body.itemId,
          text: body.text,
        }),
      );
    }

    case "remove": {
      if (typeof body.itemId !== "string") {
        return Response.json({ error: "Removing a queued prompt names it." }, { status: 400 });
      }
      return respond(await removeQueueItem(session, { threadId, itemId: body.itemId }));
    }

    case "reorder": {
      const ids = body.ids;
      if (!Array.isArray(ids) || !ids.every((id): id is string => typeof id === "string")) {
        return Response.json(
          { error: "A new queue order names every queued prompt by its id." },
          { status: 400 },
        );
      }
      return respond(await reorderQueue(session, { threadId, ids }));
    }

    case "send-now": {
      if (typeof body.itemId !== "string") {
        return Response.json({ error: "Send now names the queued prompt." }, { status: 400 });
      }
      return respond(await sendQueueItemNow(session, { threadId, itemId: body.itemId }));
    }

    case "resume":
      return respond(await resumeQueue(session, threadId));

    case "pause":
      return respond(await pauseQueue(session, threadId));

    default:
      return Response.json(
        { error: "Name one queue action: add, edit, remove, reorder, send-now, resume or pause." },
        { status: 400 },
      );
  }
}
