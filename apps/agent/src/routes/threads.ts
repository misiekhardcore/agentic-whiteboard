import { Overwrite } from "@langchain/langgraph";
import {
  CHAT_BRANCH_MISSING,
  CHAT_BRANCH_UNFINISHED,
  CHAT_EDIT_BUSY,
  CHAT_EDIT_COPIED,
  CHAT_EDIT_MISSING,
  threadTitleFromMessage,
} from "@v2/contracts";
import type { AgentThread } from "@v2/contracts";
import { zValidator } from "@v2/http/app";
import { Hono } from "hono";
import { z } from "zod";

import { createAgentGraph, pendingApprovals, readThreadState } from "../agent/graph";
import {
  branchPrefix,
  lastHumanText,
  messageTarget,
  toUiMessages,
  withAttachedPlan,
  withPendingApprovals,
} from "../agent/messages";
import { pendingView } from "../service/approvals";
import type { AgentService } from "../service/context";
import { graphForThread, threadMessages } from "../service/runs";

import { NO_STORE } from "./respond";

const FORK_INVALID = "A branch needs the chat and the message it starts at.";
const REWIND_INVALID = "An edit needs the message it replaces.";
const TRANSCRIPT_MISSING = "The transcript store is not configured.";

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
      const body = c.req.valid("json");
      const newThreadId = c.req.param("threadId");
      if (body.sourceThreadId === newThreadId) {
        return c.json({ error: "A chat cannot branch from itself." }, 400, NO_STORE);
      }

      const deps = service.dependencies();
      if (deps.checkpointer === null) {
        return c.json({ error: TRANSCRIPT_MISSING }, 503, NO_STORE);
      }

      const source = await readThreadState(graphForThread(deps, body.sourceThreadId));
      const messages = source.messages;
      const target = messageTarget(messages, body.messageId);
      const prefix = branchPrefix(messages, body.messageId);

      if (target === null || prefix === null) {
        return c.json({ code: "missing", error: CHAT_BRANCH_MISSING }, 404, NO_STORE);
      }

      const prompt = [...messages.slice(0, target.index + 1)].reverse().find((message) => {
        return message.getType() === "human";
      });
      const promptId = prompt?.id;
      const run =
        promptId === undefined
          ? undefined
          : (await deps.store.runsIn(body.sourceThreadId)).find(
              (one) => one.messageId === promptId,
            );

      if (run !== undefined && (run.status === "running" || run.status === "awaiting_approval")) {
        return c.json({ code: "unfinished", error: CHAT_BRANCH_UNFINISHED }, 409, NO_STORE);
      }

      const destination = graphForThread(deps, newThreadId);
      await createAgentGraph(destination).updateState(
        { configurable: { thread_id: newThreadId } },
        {
          messages: new Overwrite(prefix),
          outcome: null,
          plan: prefix.length === messages.length ? source.plan : null,
        },
      );

      return c.json({ title: threadTitleFromMessage(lastHumanText(prefix)) }, 200, NO_STORE);
    })
    .post("/:threadId/rewind", zValidator("json", rewindBody, REWIND_INVALID), async (c) => {
      const body = c.req.valid("json");
      const threadId = c.req.param("threadId");
      const deps = service.dependencies();
      if (deps.checkpointer === null) {
        return c.json({ error: TRANSCRIPT_MISSING }, 503, NO_STORE);
      }

      const latest = await deps.store.latestRun(threadId);
      if (
        latest !== null &&
        (latest.status === "running" || latest.status === "awaiting_approval")
      ) {
        return c.json({ code: "busy", error: CHAT_EDIT_BUSY }, 409, NO_STORE);
      }

      const messages = await threadMessages(deps, threadId);
      const target = messageTarget(messages, body.messageId);

      if (target === null) {
        return c.json({ code: "missing", error: CHAT_EDIT_MISSING }, 404, NO_STORE);
      }

      if (target.role !== "user") {
        return c.json({ error: "Only a prompt can be edited." }, 400, NO_STORE);
      }

      if (target.copied) {
        return c.json({ code: "copied", error: CHAT_EDIT_COPIED }, 409, NO_STORE);
      }

      const kept = messages.slice(0, target.index);
      const graph = createAgentGraph(graphForThread(deps, threadId));

      await graph.updateState(
        { configurable: { thread_id: threadId } },
        {
          messages: new Overwrite(kept),
          outcome: null,
          plan: null,
        },
      );

      return c.json({ ok: true }, 200, NO_STORE);
    })
    .get("/:conversationId", async (c) => {
      const conversationId = c.req.param("conversationId");
      const deps = service.dependencies();
      const run = await deps.store.latestRun(conversationId);
      const status = run?.status ?? "idle";

      let messages: AgentThread["messages"] = [];

      if (deps.checkpointer !== null) {
        const graph = graphForThread(deps, conversationId);
        const state = await readThreadState(graph);
        messages = toUiMessages(state.messages);

        if (run !== null && (run.status === "running" || run.status === "awaiting_approval")) {
          messages = withAttachedPlan(messages, state.plan);
        }

        if (run !== null && run.status === "awaiting_approval") {
          const parked = await pendingApprovals(graph);
          const pending = await Promise.all(parked.map((call) => pendingView(deps, run, call)));
          messages = withPendingApprovals(messages, pending);
        }
      }

      return c.json(
        {
          runId: run?.id ?? null,
          messages,
          status,
          abortReason: run?.abortReason ?? null,
        },
        200,
        NO_STORE,
      );
    })
    .delete("/:conversationId", async (c) => {
      const threadId = c.req.param("conversationId");
      const deps = service.dependencies();

      if (deps.threads === null) {
        return c.json({ error: "The thread store is not configured." }, 503, NO_STORE);
      }

      const thread = await deps.threads.findById(threadId);
      if (thread === null) {
        return c.json({ error: "That chat could not be found." }, 404, NO_STORE);
      }

      try {
        await deps.checkpointer?.deleteThread(thread.id);
        await deps.threads.remove(thread.id);
      } catch {
        return c.json(
          { error: "The chat could not be deleted. Nothing was removed; try again." },
          500,
          NO_STORE,
        );
      }

      return c.json({ deleted: true, threadId: thread.id }, 200, NO_STORE);
    });
}
