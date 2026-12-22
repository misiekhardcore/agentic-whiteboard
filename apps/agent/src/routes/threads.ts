import {
  CHAT_BRANCH_MISSING,
  CHAT_BRANCH_UNFINISHED,
  CHAT_EDIT_BUSY,
  CHAT_EDIT_COPIED,
  CHAT_EDIT_MISSING,
} from "@v2/contracts";
import { Hono } from "hono";
import { z } from "zod";

import type { AgentService } from "../service/context";
import { deleteThread, forkThread, readThread, rewindThread } from "../service/threads";

import { NO_STORE } from "./respond";
import { zValidator } from "./validation";

const FORK_INVALID = "A branch needs the chat and the message it starts at.";
const REWIND_INVALID = "An edit needs the message it replaces.";

const forkBody = z.object(
  {
    sourceThreadId: z.string({ error: FORK_INVALID }),
    messageId: z.string({ error: FORK_INVALID }),
  },
  { error: FORK_INVALID },
);

const rewindBody = z.object(
  {
    messageId: z.string({ error: REWIND_INVALID }),
  },
  { error: REWIND_INVALID },
);

export function threadsApp(service: AgentService) {
  return new Hono({ strict: true })
    .post("/:threadId/fork", zValidator("json", forkBody, FORK_INVALID), async (c) => {
      const result = await forkThread(service, c.req.param("threadId"), c.req.valid("json"));

      if (result.kind === "self") {
        return c.json({ error: "A chat cannot branch from itself." }, 400, NO_STORE);
      }

      if (result.kind === "no-checkpointer") {
        return c.json({ error: "The transcript store is not configured." }, 503, NO_STORE);
      }

      if (result.kind === "missing") {
        return c.json({ code: "missing", error: CHAT_BRANCH_MISSING }, 404, NO_STORE);
      }

      if (result.kind === "unfinished") {
        return c.json({ code: "unfinished", error: CHAT_BRANCH_UNFINISHED }, 409, NO_STORE);
      }

      return c.json({ title: result.title }, 200, NO_STORE);
    })
    .post("/:threadId/rewind", zValidator("json", rewindBody, REWIND_INVALID), async (c) => {
      const body = c.req.valid("json");
      const result = await rewindThread(service, c.req.param("threadId"), body.messageId);

      if (result.kind === "no-checkpointer") {
        return c.json({ error: "The transcript store is not configured." }, 503, NO_STORE);
      }

      if (result.kind === "busy") {
        return c.json({ code: "busy", error: CHAT_EDIT_BUSY }, 409, NO_STORE);
      }

      if (result.kind === "missing") {
        return c.json({ code: "missing", error: CHAT_EDIT_MISSING }, 404, NO_STORE);
      }

      if (result.kind === "not-prompt") {
        return c.json({ error: "Only a prompt can be edited." }, 400, NO_STORE);
      }

      if (result.kind === "copied") {
        return c.json({ code: "copied", error: CHAT_EDIT_COPIED }, 409, NO_STORE);
      }

      return c.json({ ok: true }, 200, NO_STORE);
    })
    .get("/:conversationId", async (c) => {
      const thread = await readThread(service, c.req.param("conversationId"));
      return c.json(thread, 200, NO_STORE);
    })
    .delete("/:conversationId", async (c) => {
      const result = await deleteThread(service, c.req.param("conversationId"));

      if (result.kind === "no-store") {
        return c.json({ error: "The thread store is not configured." }, 503, NO_STORE);
      }

      if (result.kind === "missing") {
        return c.json({ error: "That chat could not be found." }, 404, NO_STORE);
      }

      if (result.kind === "failed") {
        return c.json(
          { error: "The chat could not be deleted. Nothing was removed; try again." },
          500,
          NO_STORE,
        );
      }

      return c.json({ deleted: true, threadId: result.threadId }, 200, NO_STORE);
    });
}
