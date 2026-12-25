import { exhaustionMessage, invoke, runBudgetRead } from "@v2/capabilities";
import { isApprovalDecision, isRecord } from "@v2/contracts";
import type { ApprovalDecision } from "@v2/contracts";
import { createApp, refusalHttp } from "@v2/http/app";
import type { ContentfulStatusCode } from "hono/utils/http-status";

import { jsonBody } from "../body";

import {
  loadThread,
  openTurn,
  forwardTurn,
  decideApproval,
  stopRun,
} from "@/src/server/agent-runs";
import { capabilityContext } from "@/src/server/capability-context";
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
import {
  archiveThread,
  branchThread,
  createThread,
  deleteThread,
  listThreads,
  renameThread,
  restoreThread,
} from "@/src/server/chat-threads";
import { requireActor } from "@/src/server/identity/actor";

const NO_STORE = { "cache-control": "no-store" } as const;

type TurnBody = {
  threadId: string;
  messageId: string;
  text: string;
  workspaceId?: string;
  editMessageId?: string;
  retry?: boolean;
};

type QueueBody =
  | { threadId: string; action: "add"; text: string }
  | { threadId: string; action: "edit"; itemId: string; text: string }
  | { threadId: string; action: "remove"; itemId: string }
  | { threadId: string; action: "reorder"; ids: string[] }
  | { threadId: string; action: "send-now"; itemId: string }
  | { threadId: string; action: "resume" | "pause" };

type NewThreadBody = {
  workspaceId?: string;
  branchFrom?: { threadId: string; messageId: string };
};

type ThreadActionBody = { action: "rename"; title: string } | { action: "archive" | "restore" };

type ApprovalBody = ApprovalDecision & { runId: string; toolCallId: string };

export function agentApp() {
  return createApp()
    .get("/thread", async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to read the conversation." }, 401, NO_STORE);
      }

      const threadId = c.req.query("threadId");
      if (threadId === null || threadId === undefined || threadId.length === 0) {
        return c.json({ error: "A thread is named by its id." }, 400, NO_STORE);
      }

      const outcome = await loadThread(session, threadId);

      if (outcome.state === "refused") {
        const reply = refusalHttp({ code: outcome.code, error: outcome.message });
        return c.json(reply.body, reply.status, NO_STORE);
      }

      if (outcome.state === "unavailable") {
        return c.json({ error: outcome.message }, 503, NO_STORE);
      }

      return c.json(outcome.thread, 200, NO_STORE);
    })
    .post("/turns", jsonBody<TurnBody>(), async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to talk to the agent." }, 401, NO_STORE);
      }

      const request = c.req.raw;
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        body = null;
      }

      if (
        !isRecord(body) ||
        typeof body.threadId !== "string" ||
        typeof body.messageId !== "string" ||
        typeof body.text !== "string"
      ) {
        return c.json({ error: "A turn needs a thread, a message id and text." }, 400, NO_STORE);
      }

      const workspaceId = body.workspaceId === undefined ? null : body.workspaceId;
      if (workspaceId !== null && typeof workspaceId !== "string") {
        return c.json({ error: "A workspace is named by its id." }, 400, NO_STORE);
      }

      const editMessageId = body.editMessageId === undefined ? null : body.editMessageId;
      if (editMessageId !== null && typeof editMessageId !== "string") {
        return c.json({ error: "An edited turn names the message it replaces." }, 400, NO_STORE);
      }

      const retry = body.retry === undefined ? false : body.retry;
      if (typeof retry !== "boolean") {
        return c.json({ error: "A retry is a yes or a no." }, 400, NO_STORE);
      }

      const text = body.text.trim();
      if (text.length === 0 || text.length > 32_000) {
        return c.json(
          { error: "The message must be between 1 and 32000 characters." },
          400,
          NO_STORE,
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
        return c.json(reply.body, reply.status, NO_STORE);
      }

      if (opened.state === "exhausted") {
        return c.json(
          { code: "out-of-credits", error: opened.message, budget: opened.budget },
          402,
          NO_STORE,
        );
      }

      if (opened.state === "busy") {
        return c.json(
          { status: "running", error: "The agent is already running in this conversation." },
          409,
          NO_STORE,
        );
      }

      if (opened.state === "existing") {
        return c.json({ runId: opened.runId, status: opened.status }, 200, NO_STORE);
      }

      return forwardTurn(opened.runId, text, opened.retry === true, session);
    })
    .get("/queue", async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to read your queued prompts." }, 401, NO_STORE);
      }

      const threadId = c.req.query("threadId");
      if (threadId === null || threadId === undefined || threadId.length === 0) {
        return c.json({ error: "A chat is named by its id." }, 400, NO_STORE);
      }

      const outcome = await listQueue(session, threadId);
      if (outcome.state === "refused") {
        const reply = refusalHttp({ code: outcome.code, error: outcome.message });
        return c.json(reply.body, reply.status, NO_STORE);
      }
      return c.json(outcome.value, 200, NO_STORE);
    })
    .post("/queue", jsonBody<QueueBody>(), async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to change your queued prompts." }, 401, NO_STORE);
      }

      const request = c.req.raw;
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        body = null;
      }

      if (!isRecord(body) || typeof body.threadId !== "string" || typeof body.action !== "string") {
        return c.json({ error: "A queue change names a chat and one action." }, 400, NO_STORE);
      }

      const threadId = body.threadId;

      switch (body.action) {
        case "add": {
          if (typeof body.text !== "string") {
            return c.json({ error: "A queued prompt needs its text." }, 400, NO_STORE);
          }
          const outcome = await addQueueItem(session, threadId, body.text);
          if (outcome.state === "refused") {
            const reply = refusalHttp({ code: outcome.code, error: outcome.message });
            return c.json(reply.body, reply.status, NO_STORE);
          }
          return c.json(outcome.value, 200, NO_STORE);
        }
        case "edit": {
          if (typeof body.itemId !== "string" || typeof body.text !== "string") {
            return c.json(
              { error: "Editing a queued prompt names it and its new text." },
              400,
              NO_STORE,
            );
          }
          const outcome = await editQueueItem(session, {
            threadId,
            itemId: body.itemId,
            text: body.text,
          });
          if (outcome.state === "refused") {
            const reply = refusalHttp({ code: outcome.code, error: outcome.message });
            return c.json(reply.body, reply.status, NO_STORE);
          }
          return c.json(outcome.value, 200, NO_STORE);
        }
        case "remove": {
          if (typeof body.itemId !== "string") {
            return c.json({ error: "Removing a queued prompt names it." }, 400, NO_STORE);
          }
          const outcome = await removeQueueItem(session, { threadId, itemId: body.itemId });
          if (outcome.state === "refused") {
            const reply = refusalHttp({ code: outcome.code, error: outcome.message });
            return c.json(reply.body, reply.status, NO_STORE);
          }
          return c.json(outcome.value, 200, NO_STORE);
        }
        case "reorder": {
          if (!Array.isArray(body.ids) || body.ids.some((id: unknown) => typeof id !== "string")) {
            return c.json(
              { error: "A new queue order names every queued prompt by its id." },
              400,
              NO_STORE,
            );
          }
          const outcome = await reorderQueue(session, { threadId, ids: body.ids as string[] });
          if (outcome.state === "refused") {
            const reply = refusalHttp({ code: outcome.code, error: outcome.message });
            return c.json(reply.body, reply.status, NO_STORE);
          }
          return c.json(outcome.value, 200, NO_STORE);
        }
        case "send-now": {
          if (typeof body.itemId !== "string") {
            return c.json({ error: "Send now names the queued prompt." }, 400, NO_STORE);
          }
          const outcome = await sendQueueItemNow(session, { threadId, itemId: body.itemId });
          if (outcome.state === "refused") {
            const reply = refusalHttp({ code: outcome.code, error: outcome.message });
            return c.json(reply.body, reply.status, NO_STORE);
          }
          return c.json(outcome.value, 200, NO_STORE);
        }
        case "resume": {
          const outcome = await resumeQueue(session, threadId);
          if (outcome.state === "refused") {
            const reply = refusalHttp({ code: outcome.code, error: outcome.message });
            return c.json(reply.body, reply.status, NO_STORE);
          }
          return c.json(outcome.value, 200, NO_STORE);
        }
        case "pause": {
          const outcome = await pauseQueue(session, threadId);
          if (outcome.state === "refused") {
            const reply = refusalHttp({ code: outcome.code, error: outcome.message });
            return c.json(reply.body, reply.status, NO_STORE);
          }
          return c.json(outcome.value, 200, NO_STORE);
        }
        default:
          return c.json(
            {
              error:
                "Name one queue action: add, edit, remove, reorder, send-now, resume or pause.",
            },
            400,
            NO_STORE,
          );
      }
    })
    .get("/threads", async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to read your chats." }, 401, NO_STORE);
      }

      const archived = c.req.query("archived") === "1";
      const cursor = c.req.query("cursor") ?? undefined;
      const limitRaw = c.req.query("limit");
      const limit = limitRaw === undefined ? undefined : Number(limitRaw);

      const outcome = await listThreads(session, {
        includeArchived: archived,
        cursor,
        limit: Number.isNaN(limit) ? undefined : limit,
      });

      if (outcome.state === "refused") {
        const reply = refusalHttp({ code: outcome.code, error: outcome.message });
        return c.json(reply.body, reply.status, NO_STORE);
      }

      return c.json(outcome.value, 200, NO_STORE);
    })
    .post("/threads", jsonBody<NewThreadBody>(), async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to start a chat." }, 401, NO_STORE);
      }

      const request = c.req.raw;
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        body = null;
      }

      const workspaceId =
        isRecord(body) && typeof body.workspaceId === "string" ? body.workspaceId : null;

      const branchFrom = isRecord(body) ? body.branchFrom : undefined;
      if (branchFrom !== undefined) {
        if (
          !isRecord(branchFrom) ||
          typeof branchFrom.threadId !== "string" ||
          typeof branchFrom.messageId !== "string"
        ) {
          return c.json(
            { error: "A branch needs the chat and the message it starts at." },
            400,
            NO_STORE,
          );
        }

        const branched = await branchThread(session, {
          threadId: branchFrom.threadId,
          messageId: branchFrom.messageId,
          workspaceId,
        });

        if (branched.state === "refused") {
          const reply = refusalHttp({ code: branched.code, error: branched.message });
          return c.json(reply.body, reply.status, NO_STORE);
        }

        return c.json(branched.value, 200, NO_STORE);
      }

      const outcome = await createThread(session, workspaceId);

      if (outcome.state === "refused") {
        const reply = refusalHttp({ code: outcome.code, error: outcome.message });
        return c.json(reply.body, reply.status, NO_STORE);
      }

      return c.json(outcome.value, 200, NO_STORE);
    })
    .patch("/threads/:id", jsonBody<ThreadActionBody>(), async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to change your chats." }, 401, NO_STORE);
      }

      const id = c.req.param("id");
      const request = c.req.raw;
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        body = null;
      }
      const action = isRecord(body) && typeof body.action === "string" ? body.action : "";

      if (action === "rename") {
        const title = isRecord(body) && typeof body.title === "string" ? body.title : "";
        const outcome = await renameThread(session, id, title);
        if (outcome.state === "refused") {
          const reply = refusalHttp({ code: outcome.code, error: outcome.message });
          return c.json(reply.body, reply.status, NO_STORE);
        }
        return c.json(outcome.value, 200, NO_STORE);
      }

      if (action === "archive" || action === "restore") {
        const outcome =
          action === "archive"
            ? await archiveThread(session, id)
            : await restoreThread(session, id);
        if (outcome.state === "refused") {
          const reply = refusalHttp({ code: outcome.code, error: outcome.message });
          return c.json(reply.body, reply.status, NO_STORE);
        }
        return c.json(outcome.value, 200, NO_STORE);
      }

      return c.json({ error: "Name one action: rename, archive or restore." }, 400, NO_STORE);
    })
    .delete("/threads/:id", async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to delete your chats." }, 401, NO_STORE);
      }

      const id = c.req.param("id");
      const outcome = await deleteThread(session, id);

      if (outcome.state === "refused") {
        const reply = refusalHttp({ code: outcome.code, error: outcome.message });
        return c.json(reply.body, reply.status, NO_STORE);
      }

      return c.json(outcome.value, 200, NO_STORE);
    })
    .post("/runs/:runId/stop", async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to stop the agent." }, 401, NO_STORE);
      }

      const runId = c.req.param("runId");
      const status = await stopRun(session, runId);

      if (status === null) {
        const reply = refusalHttp({ code: "not-found", error: "That run could not be found." });
        return c.json(reply.body, reply.status, NO_STORE);
      }

      return c.json({ status }, 200, NO_STORE);
    })
    .get("/budget", async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to see your credits." }, 401, NO_STORE);
      }

      const request = c.req.raw;
      const result = await invoke(runBudgetRead, capabilityContext(session, request.headers), {});

      if (!result.ok) {
        const reply = refusalHttp(result);
        return c.json(reply.body, reply.status, NO_STORE);
      }

      return c.json(
        {
          budget: result.budget,
          message: result.budget.allowed ? null : exhaustionMessage(result.budget),
        },
        200,
        NO_STORE,
      );
    })
    .post("/approvals/decision", jsonBody<ApprovalBody>(), async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to answer this approval." }, 401, NO_STORE);
      }

      const request = c.req.raw;
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        body = null;
      }

      if (
        typeof body !== "object" ||
        body === null ||
        !isApprovalDecision(body) ||
        typeof (body as { runId?: unknown }).runId !== "string" ||
        typeof (body as { toolCallId?: unknown }).toolCallId !== "string" ||
        ((body as { decision?: unknown }).decision === "revise" &&
          (typeof (body as { note?: unknown }).note !== "string" ||
            (body as { note: string }).note.trim().length === 0))
      ) {
        return c.json(
          {
            error: "Answer the run and call with approve, reject or revise — and a note to revise.",
          },
          400,
          NO_STORE,
        );
      }

      const answer = body as ApprovalDecision & { runId: string; toolCallId: string };
      const outcome = await decideApproval(
        session,
        { runId: answer.runId, toolCallId: answer.toolCallId },
        body,
      );

      if (outcome.state === "refused") {
        return c.json(
          { error: outcome.message },
          outcome.httpStatus as ContentfulStatusCode,
          NO_STORE,
        );
      }

      return c.json({ status: outcome.runStatus }, 200, NO_STORE);
    });
}
