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

type CreateThreadBody = {
  workspaceId: string;
  surface: "document" | "canvas";
  blockId?: string | null;
  anchorStart?: string | null;
  anchorEnd?: string | null;
  shapeId?: string | null;
  anchorX?: number | null;
  anchorY?: number | null;
  anchorQuote: string;
  body: string;
};

type ReplyBody = { body: string };
type EditBody = { body: string };
type ResolveBody = { resolved?: boolean };

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function commentsApp() {
  return createApp()
    .get("/threads", async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to read comments." }, 401, NO_STORE);
      }
      const workspaceId = c.req.query("workspaceId");
      if (workspaceId === undefined || workspaceId.length === 0) {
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
    .post("/threads", jsonBody<CreateThreadBody>(), async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to add a comment." }, 401, NO_STORE);
      }
      const body = await readJson(c.req.raw);
      if (
        !isRecord(body) ||
        typeof body.workspaceId !== "string" ||
        typeof body.anchorQuote !== "string" ||
        typeof body.body !== "string"
      ) {
        return c.json({ error: "A comment needs a workspace, a quote and a body." }, 400, NO_STORE);
      }
      const outcome = await createThread(session, {
        workspaceId: body.workspaceId,
        surface: body.surface === "canvas" ? "canvas" : "document",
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
      const outcome = await listComments(session, c.req.param("threadId"));
      if (outcome.state === "refused") {
        const reply = refusalHttp({ code: outcome.code, error: outcome.message });
        return c.json(reply.body, reply.status, NO_STORE);
      }
      return c.json(outcome.value, 200, NO_STORE);
    })
    .post("/threads/:threadId/replies", jsonBody<ReplyBody>(), async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to reply." }, 401, NO_STORE);
      }
      const body = await readJson(c.req.raw);
      if (!isRecord(body) || typeof body.body !== "string") {
        return c.json({ error: "A reply needs its text." }, 400, NO_STORE);
      }
      const outcome = await reply(session, { threadId: c.req.param("threadId"), body: body.body });
      if (outcome.state === "refused") {
        const response = refusalHttp({ code: outcome.code, error: outcome.message });
        return c.json(response.body, response.status, NO_STORE);
      }
      return c.json(outcome.value, 201, NO_STORE);
    })
    .post("/threads/:threadId/resolve", jsonBody<ResolveBody>(), async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to resolve." }, 401, NO_STORE);
      }
      const body = await readJson(c.req.raw);
      const resolved = isRecord(body) && typeof body.resolved === "boolean" ? body.resolved : true;
      const outcome = await resolveThread(session, {
        threadId: c.req.param("threadId"),
        resolved,
      });
      if (outcome.state === "refused") {
        const response = refusalHttp({ code: outcome.code, error: outcome.message });
        return c.json(response.body, response.status, NO_STORE);
      }
      return c.json(outcome.value, 200, NO_STORE);
    })
    .delete("/threads/:threadId", async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to delete." }, 401, NO_STORE);
      }
      const outcome = await deleteThread(session, c.req.param("threadId"));
      if (outcome.state === "refused") {
        const response = refusalHttp({ code: outcome.code, error: outcome.message });
        return c.json(response.body, response.status, NO_STORE);
      }
      return c.json(outcome.value, 200, NO_STORE);
    })
    .patch("/comments/:commentId", jsonBody<EditBody>(), async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to edit." }, 401, NO_STORE);
      }
      const body = await readJson(c.req.raw);
      if (!isRecord(body) || typeof body.body !== "string") {
        return c.json({ error: "An edit needs its text." }, 400, NO_STORE);
      }
      const outcome = await editComment(session, {
        commentId: c.req.param("commentId"),
        body: body.body,
      });
      if (outcome.state === "refused") {
        const response = refusalHttp({ code: outcome.code, error: outcome.message });
        return c.json(response.body, response.status, NO_STORE);
      }
      return c.json(outcome.value, 200, NO_STORE);
    })
    .delete("/comments/:commentId", async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to delete." }, 401, NO_STORE);
      }
      const outcome = await deleteComment(session, c.req.param("commentId"));
      if (outcome.state === "refused") {
        const response = refusalHttp({ code: outcome.code, error: outcome.message });
        return c.json(response.body, response.status, NO_STORE);
      }
      return c.json(outcome.value, 200, NO_STORE);
    });
}
