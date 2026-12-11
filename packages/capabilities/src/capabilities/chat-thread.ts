import {
  ARCHIVED_THREAD_LIFETIME_DAYS,
  CHANGE_KEYS,
  CHAT_BRANCH_MISSING,
  CHAT_BRANCH_UNFINISHED,
  CHAT_TITLE_MAX,
} from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { can } from "../can";
import type { ChatThreadRecord, ChatThreadSummaryRecord } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

export const DEFAULT_THREAD_PAGE = 20;

export const MAX_THREAD_PAGE = 50;

const threadChanges = () => [{ key: CHANGE_KEYS.threads, scope: "person" as const }];

function summaryOf(thread: ChatThreadRecord): ChatThreadSummaryRecord {
  return {
    id: thread.id,
    title: thread.title,
    context:
      thread.workspaceId === null
        ? null
        : { workspaceId: thread.workspaceId, workspaceName: thread.workspaceName },
    lastActivityAt: thread.updatedAt,
    archivedAt: thread.archivedAt,
    branchedFrom:
      thread.branchedFromId === null || thread.branchedFromMessageId === null
        ? null
        : { threadId: thread.branchedFromId, messageId: thread.branchedFromMessageId },
  };
}

function ownerOf(actor: { userId: string; accountId: string }): {
  userId: string;
  accountId: string;
} {
  return { userId: actor.userId, accountId: actor.accountId };
}

export const createChatThread = defineCapability<
  { workspaceId?: string | null },
  { thread: ChatThreadSummaryRecord },
  { userId: string; accountId: string } | typeof AGENT_CALL
>({
  name: "chat.thread.create",
  description: "Create a chat thread, started about a workspace or with no context.",
  input: z.object({ workspaceId: z.string().min(1).nullable().optional() }),
  authorize: (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const owner = ownerOf(context.actor);
    return can(context.actor, "thread.write", owner) ? owner : null;
  },
  run: async (context, input, owner) => {
    if (owner === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["chat.thread.create"]);

    const thread = await context.threads.create({
      userId: owner.userId,
      accountId: owner.accountId,
      workspaceId: input.workspaceId ?? null,
    });

    return success({ thread: summaryOf(thread) });
  },
  changes: threadChanges,
});

export const branchChatThread = defineCapability<
  { threadId: string; messageId: string; workspaceId?: string | null },
  { thread: ChatThreadSummaryRecord },
  ChatThreadRecord | typeof AGENT_CALL
>({
  name: "chat.thread.branch",
  description: "Start a new chat that begins with a copy of this one through a chosen message.",
  input: z.object({
    threadId: z.string().min(1),
    messageId: z.string().min(1),
    workspaceId: z.string().min(1).nullable().optional(),
  }),
  authorize: async (context, input) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const thread = await context.threads.findById(input.threadId);
    if (thread === null) return null;

    return can(context.actor, "thread.write", thread) ? thread : null;
  },
  run: async (context, input, thread) => {
    if (thread === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["chat.thread.branch"]);

    const newThreadId = crypto.randomUUID();

    let forked: Awaited<ReturnType<typeof context.threads.fork>>;
    try {
      forked = await context.threads.fork({
        newThreadId,
        threadId: thread.id,
        messageId: input.messageId,
      });
    } catch (error) {
      return refusal(
        "unavailable",
        error instanceof Error
          ? error.message
          : "The branch could not be made. Nothing changed; try again.",
      );
    }

    if (!forked.ok) {
      return forked.reason === "missing"
        ? refusal("not-found", CHAT_BRANCH_MISSING)
        : refusal("conflict", CHAT_BRANCH_UNFINISHED);
    }

    try {
      const created = await context.threads.create({
        id: newThreadId,
        userId: thread.userId,
        accountId: thread.accountId,
        workspaceId: input.workspaceId ?? thread.workspaceId,
        title: forked.title,
        branchedFromId: thread.id,
        branchedFromMessageId: input.messageId,
      });

      return success({ thread: summaryOf(created) });
    } catch {
      await context.threads.remove(newThreadId).catch(() => undefined);
      return refusal("unavailable", "The branch could not be saved. Nothing changed; try again.");
    }
  },
  changes: threadChanges,
});

export const listChatThreads = defineCapability<
  { includeArchived?: boolean; limit?: number; cursor?: string },
  { threads: ChatThreadSummaryRecord[]; nextCursor: string | null; total: number },
  { userId: string } | typeof AGENT_CALL
>({
  name: "chat.thread.list",
  description: "List the person's chats, newest first: one page with nextCursor and total.",
  input: z.object({
    includeArchived: z.boolean().optional(),
    limit: z.number().int().min(1).max(MAX_THREAD_PAGE).optional(),
    cursor: z.string().min(1).optional(),
  }),
  authorize: (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const owner = ownerOf(context.actor);
    return can(context.actor, "thread.read", owner) ? { userId: owner.userId } : null;
  },
  run: async (context, input, scope) => {
    if (scope === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["chat.thread.list"]);

    const page = await context.threads.list({
      userId: scope.userId,
      includeArchived: input.includeArchived ?? false,
      limit: input.limit ?? DEFAULT_THREAD_PAGE,
      cursor: input.cursor,
    });

    if (input.cursor !== undefined && page.threads.length === 0) {
      return refusal("not-found", "That page is no longer in the chat history.");
    }

    return success(page);
  },
});

export const readChatThread = defineCapability<
  { threadId: string },
  { thread: ChatThreadSummaryRecord },
  ChatThreadRecord | typeof AGENT_CALL
>({
  name: "chat.thread.read",
  description: "Read one of the person's chats with its context and last activity.",
  input: z.object({ threadId: z.string().min(1) }),
  authorize: async (context, input) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const thread = await context.threads.findById(input.threadId);
    if (thread === null) return null;

    return can(context.actor, "thread.read", thread) ? thread : null;
  },
  run: (_context, _input, thread) => {
    if (thread === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["chat.thread.read"]);

    return success({ thread: summaryOf(thread) });
  },
});

export const renameChatThread = defineCapability<
  { threadId: string; title: string },
  { thread: ChatThreadSummaryRecord },
  ChatThreadRecord | typeof AGENT_CALL
>({
  name: "chat.thread.rename",
  description: "Rename one of the person's chats; nothing else changes.",
  input: z.object({
    threadId: z.string().min(1),
    title: z.string().trim().min(1).max(CHAT_TITLE_MAX),
  }),
  authorize: async (context, input) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const thread = await context.threads.findById(input.threadId);
    if (thread === null) return null;

    return can(context.actor, "thread.write", thread) ? thread : null;
  },
  run: async (context, input, thread) => {
    if (thread === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["chat.thread.rename"]);

    const renamed = await context.threads.rename({ id: thread.id, title: input.title });
    return success({ thread: summaryOf(renamed) });
  },
  changes: threadChanges,
});

export const archiveChatThread = defineCapability<
  { threadId: string },
  { thread: ChatThreadSummaryRecord },
  ChatThreadRecord | typeof AGENT_CALL
>({
  name: "chat.thread.archive",
  description: "Archive one of the person's chats; it stays readable for thirty days.",
  input: z.object({ threadId: z.string().min(1) }),
  authorize: async (context, input) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const thread = await context.threads.findById(input.threadId);
    if (thread === null) return null;

    return can(context.actor, "thread.write", thread) ? thread : null;
  },
  run: async (context, _input, thread) => {
    if (thread === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["chat.thread.archive"]);

    const deletedAt = new Date(
      Date.now() + ARCHIVED_THREAD_LIFETIME_DAYS * 24 * 60 * 60 * 1_000,
    ).toISOString();

    const archived = await context.threads.setArchived({
      id: thread.id,
      archived: true,
      deletedAt,
    });

    return success({ thread: summaryOf(archived) });
  },
  changes: threadChanges,
});

export const restoreChatThread = defineCapability<
  { threadId: string },
  { thread: ChatThreadSummaryRecord },
  ChatThreadRecord | typeof AGENT_CALL
>({
  name: "chat.thread.restore",
  description: "Restore an archived chat before its thirty days end.",
  input: z.object({ threadId: z.string().min(1) }),
  authorize: async (context, input) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const thread = await context.threads.findById(input.threadId);
    if (thread === null) return null;

    return can(context.actor, "thread.write", thread) ? thread : null;
  },
  run: async (context, _input, thread) => {
    if (thread === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["chat.thread.restore"]);

    const restored = await context.threads.setArchived({
      id: thread.id,
      archived: false,
      deletedAt: null,
    });

    return success({ thread: summaryOf(restored) });
  },
  changes: threadChanges,
});

export const deleteChatThread = defineCapability<
  { threadId: string },
  { threadId: string; deleted: true },
  ChatThreadRecord | typeof AGENT_CALL
>({
  name: "chat.thread.delete",
  description: "Delete one of the person's chats and its transcript together.",
  input: z.object({ threadId: z.string().min(1) }),
  authorize: async (context, input) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const thread = await context.threads.findById(input.threadId);
    if (thread === null) return null;

    return can(context.actor, "thread.write", thread) ? thread : null;
  },
  run: async (context, _input, thread) => {
    if (thread === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["chat.thread.delete"]);

    try {
      await context.threads.remove(thread.id);
    } catch (error) {
      return refusal(
        "unavailable",
        error instanceof Error
          ? error.message
          : "The chat could not be deleted. Nothing was removed; try again.",
      );
    }

    return success({ threadId: thread.id, deleted: true as const });
  },
  changes: threadChanges,
});
