import { isRecord } from "@v2/contracts";
import { createApp, refusalHttp } from "@v2/http/app";

import { jsonBody } from "../body";

import {
  createThread,
  deleteComment,
  deleteThread,
  editComment,
  listComments,
  listThreads,
  reply,
  resolveThread,
} from "@/src/server/comment-threads";
import { requireActor } from "@/src/server/identity/actor";

const NO_STORE = { "cache-control": "no-store" } as const;

export function commentsApp() {
  return createApp()
    .get("/threads", async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to read comments." }, 401, NO_STORE);
      }
      const workspaceId = c.req.query("workspaceId");
      if (workspaceId === null || workspaceId === undefined || workspaceId.length === 0) {
        return c.json({ error: "A workspace is named by its id." }, 400, NO_STORE);
      }
      const surface = c.req.query("surface");
      const outcome = await listThreads(session, {
        workspaceId,
        surface: surface === "document" || surface === "canvas" ? surface : undefined,
      });
      if (outcome.state === "refused") {
        const reply = refusalHttp({ code: outcome.code, error: outcome.message });
        return c.json(reply.body, reply.status, NO_STORE);
      }
      return c.json(outcome.value, 200, NO_STORE);
    })
    .post("/threads", jsonBody<Record<string, unknown>>(), async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to add a comment." }, 401, NO_STORE);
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
        typeof body.workspaceId !== "string" ||
        typeof body.anchorQuote !== "string" ||
        typeof body.body !== "string"
      ) {
        return c.json({ error: "A comment needs a workspace, a quote and a body." }, 400, NO_STORE);
      }
      const surface = body.surface === "canvas" ? "canvas" : "document";
      const outcome = await createThread(session, {
        workspaceId: body.workspaceId,
        surface,
        blockId: typeof body.blockId === "string" ? body.blockId : null,
        anchorStart: typeof body.anchorStart === "string" ? body.anchorStart : null,
        anchorEnd: typeof body.anchorEnd === "string" ? body.anchorEnd : null,
        shapeId: typeof body.shapeId === "string" ? body.shapeId : null,
        anchorX: typeof body.anchorX === "number" ? body.anchorX : null,
        anchorY: typeof body.anchorY === "number" ? body.anchorY : null,
        anchorQuote: body.anchorQuote,
        body: body.body,
      });
      if (outcome.state === "refused") {
        const reply = refusalHttp({ code: outcome.code, error: outcome.message });
        return c.json(reply.body, reply.status, NO_STORE);
      }
      return c.json(outcome.value, 201, NO_STORE);
    })
    .get("/threads/:threadId/comments", async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to read comments." }, 401, NO_STORE);
      }
      const threadId = c.req.param("threadId");
      const outcome = await listComments(session, threadId);
      if (outcome.state === "refused") {
        const reply = refusalHttp({ code: outcome.code, error: outcome.message });
        return c.json(reply.body, reply.status, NO_STORE);
      }
      return c.json(outcome.value, 200, NO_STORE);
    })
    .post("/threads/:threadId/replies", jsonBody<Record<string, unknown>>(), async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to reply." }, 401, NO_STORE);
      }
      const threadId = c.req.param("threadId");
      const request = c.req.raw;
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        body = null;
      }
      if (!isRecord(body) || typeof body.body !== "string") {
        return c.json({ error: "A reply needs its text." }, 400, NO_STORE);
      }
      const outcome = await reply(session, { threadId, body: body.body });
      if (outcome.state === "refused") {
        const reply = refusalHttp({ code: outcome.code, error: outcome.message });
        return c.json(reply.body, reply.status, NO_STORE);
      }
      return c.json(outcome.value, 201, NO_STORE);
    })
    .post("/threads/:threadId/resolve", jsonBody<Record<string, unknown>>(), async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to resolve." }, 401, NO_STORE);
      }
      const threadId = c.req.param("threadId");
      const request = c.req.raw;
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        body = null;
      }
      const resolved = isRecord(body) && typeof body.resolved === "boolean" ? body.resolved : true;
      const outcome = await resolveThread(session, { threadId, resolved });
      if (outcome.state === "refused") {
        const reply = refusalHttp({ code: outcome.code, error: outcome.message });
        return c.json(reply.body, reply.status, NO_STORE);
      }
      return c.json(outcome.value, 200, NO_STORE);
    })
    .delete("/threads/:threadId", async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to delete." }, 401, NO_STORE);
      }
      const threadId = c.req.param("threadId");
      const outcome = await deleteThread(session, threadId);
      if (outcome.state === "refused") {
        const reply = refusalHttp({ code: outcome.code, error: outcome.message });
        return c.json(reply.body, reply.status, NO_STORE);
      }
      return c.json(outcome.value, 200, NO_STORE);
    })
    .patch("/comments/:commentId", jsonBody<Record<string, unknown>>(), async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to edit." }, 401, NO_STORE);
      }
      const commentId = c.req.param("commentId");
      const request = c.req.raw;
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        body = null;
      }
      if (!isRecord(body) || typeof body.body !== "string") {
        return c.json({ error: "An edit needs its text." }, 400, NO_STORE);
      }
      const outcome = await editComment(session, { commentId, body: body.body });
      if (outcome.state === "refused") {
        const reply = refusalHttp({ code: outcome.code, error: outcome.message });
        return c.json(reply.body, reply.status, NO_STORE);
      }
      return c.json(outcome.value, 200, NO_STORE);
    })
    .delete("/comments/:commentId", async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to delete." }, 401, NO_STORE);
      }
      const commentId = c.req.param("commentId");
      const outcome = await deleteComment(session, commentId);
      if (outcome.state === "refused") {
        const reply = refusalHttp({ code: outcome.code, error: outcome.message });
        return c.json(reply.body, reply.status, NO_STORE);
      }
      return c.json(outcome.value, 200, NO_STORE);
    });
}
