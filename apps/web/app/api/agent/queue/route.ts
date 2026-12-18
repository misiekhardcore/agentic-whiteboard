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
import { statusOf } from "@/src/server/refusal-status";

const NO_STORE = { "cache-control": "no-store" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function refused(outcome: QueueOutcome<object>): Response | null {
  if (outcome.state === "ready") return null;

  return Response.json(
    { code: outcome.code, error: outcome.message },
    { status: statusOf(outcome.code), headers: NO_STORE },
  );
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

  const outcome = await listQueue(session, threadId);
  const denied = refused(outcome);
  if (denied !== null) return denied;
  if (outcome.state !== "ready") throw new Error("expected a ready queue");

  return Response.json(outcome.value, { headers: NO_STORE });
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
      const outcome = await addQueueItem(session, threadId, body.text);
      const denied = refused(outcome);
      if (denied !== null) return denied;
      return Response.json(outcome.state === "ready" ? outcome.value : null, { headers: NO_STORE });
    }

    case "edit": {
      if (typeof body.itemId !== "string" || typeof body.text !== "string") {
        return Response.json(
          { error: "Editing a queued prompt names it and its new text." },
          { status: 400 },
        );
      }
      const outcome = await editQueueItem(session, {
        threadId,
        itemId: body.itemId,
        text: body.text,
      });
      const denied = refused(outcome);
      if (denied !== null) return denied;
      return Response.json(outcome.state === "ready" ? outcome.value : null, { headers: NO_STORE });
    }

    case "remove": {
      if (typeof body.itemId !== "string") {
        return Response.json({ error: "Removing a queued prompt names it." }, { status: 400 });
      }
      const outcome = await removeQueueItem(session, { threadId, itemId: body.itemId });
      const denied = refused(outcome);
      if (denied !== null) return denied;
      return Response.json(outcome.state === "ready" ? outcome.value : null, { headers: NO_STORE });
    }

    case "reorder": {
      if (!Array.isArray(body.ids) || body.ids.some((id: unknown) => typeof id !== "string")) {
        return Response.json(
          { error: "A new queue order names every queued prompt by its id." },
          { status: 400 },
        );
      }
      const outcome = await reorderQueue(session, { threadId, ids: body.ids as string[] });
      const denied = refused(outcome);
      if (denied !== null) return denied;
      return Response.json(outcome.state === "ready" ? outcome.value : null, { headers: NO_STORE });
    }

    case "send-now": {
      if (typeof body.itemId !== "string") {
        return Response.json({ error: "Send now names the queued prompt." }, { status: 400 });
      }
      const outcome = await sendQueueItemNow(session, { threadId, itemId: body.itemId });
      const denied = refused(outcome);
      if (denied !== null) return denied;
      return Response.json(outcome.state === "ready" ? outcome.value : null, { headers: NO_STORE });
    }

    case "resume": {
      const outcome = await resumeQueue(session, threadId);
      const denied = refused(outcome);
      if (denied !== null) return denied;
      return Response.json(outcome.state === "ready" ? outcome.value : null, { headers: NO_STORE });
    }

    case "pause": {
      const outcome = await pauseQueue(session, threadId);
      const denied = refused(outcome);
      if (denied !== null) return denied;
      return Response.json(outcome.state === "ready" ? outcome.value : null, { headers: NO_STORE });
    }

    default:
      return Response.json(
        { error: "Name one queue action: add, edit, remove, reorder, send-now, resume or pause." },
        { status: 400 },
      );
  }
}
