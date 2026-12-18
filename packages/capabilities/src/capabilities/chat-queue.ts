import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import type { ReadyContext } from "../absent-ports";
import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { can } from "../can";
import type { ChatQueueItemRecord, ChatQueueRecord, ChatThreadRecord } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

export const QUEUE_MAX_ITEMS = 10;

export const QUEUE_TEXT_MAX = 32_000;

const queueChanges = () => [{ key: CHANGE_KEYS.queue, scope: "person" as const }];

const queueText = z.string().trim().min(1).max(QUEUE_TEXT_MAX);

const threadIdInput = z.object({ threadId: z.string().min(1) });

function authorizePerson(
  context: ReadyContext,
  threadId: string,
  action: "thread.read" | "thread.write",
): Promise<ChatThreadRecord | typeof AGENT_CALL | null> {
  if (context.actor.type === "agent") return Promise.resolve(AGENT_CALL);

  return context.threads.findById(threadId).then((thread) => {
    if (thread === null) return null;
    return can(context.actor, action, thread) ? thread : null;
  });
}

export const listChatQueue = defineCapability<
  { threadId: string },
  ChatQueueRecord,
  ChatThreadRecord | typeof AGENT_CALL
>({
  name: "chat.queue.list",
  description:
    "Read a chat's queued prompts in the order they will be sent and whether the queue runs.",
  input: threadIdInput,
  authorize: (context, input) => authorizePerson(context, input.threadId, "thread.read"),
  run: async (context, input, thread) => {
    if (thread === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["chat.queue.list"]);

    const queue = await context.queues.read(input.threadId);
    return success(queue ?? { paused: false, items: [] });
  },
});

export const addChatQueueItem = defineCapability<
  { threadId: string; text: string },
  { item: ChatQueueItemRecord },
  ChatThreadRecord | typeof AGENT_CALL
>({
  name: "chat.queue.add",
  description: "Add a text prompt to a chat's queue, at most ten per chat.",
  input: z.object({ threadId: z.string().min(1), text: queueText }),
  authorize: (context, input) => authorizePerson(context, input.threadId, "thread.write"),
  run: async (context, input, thread) => {
    if (thread === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["chat.queue.add"]);

    const added = await context.queues.add({
      threadId: input.threadId,
      text: input.text,
      limit: QUEUE_MAX_ITEMS,
    });

    if (added.state === "missing") {
      return refusal("not-found", "That chat is no longer there.");
    }

    if (added.state === "limit-reached") {
      return refusal(
        "conflict",
        `A chat holds at most ${QUEUE_MAX_ITEMS} queued prompts. Remove one before adding another.`,
      );
    }

    return success({ item: added.item });
  },
  changes: queueChanges,
});

export const editChatQueueItem = defineCapability<
  { threadId: string; itemId: string; text: string },
  { item: ChatQueueItemRecord },
  ChatThreadRecord | typeof AGENT_CALL
>({
  name: "chat.queue.edit",
  description: "Change the text of one queued prompt in a chat without moving it.",
  input: z.object({
    threadId: z.string().min(1),
    itemId: z.string().min(1),
    text: queueText,
  }),
  authorize: (context, input) => authorizePerson(context, input.threadId, "thread.write"),
  run: async (context, input, thread) => {
    if (thread === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["chat.queue.edit"]);

    const edited = await context.queues.edit({
      threadId: input.threadId,
      itemId: input.itemId,
      text: input.text,
    });

    if (edited === null) {
      return refusal("not-found", "That queued prompt is no longer in the queue.");
    }

    return success({ item: edited });
  },
  changes: queueChanges,
});

export const removeChatQueueItem = defineCapability<
  { threadId: string; itemId: string },
  { itemId: string },
  ChatThreadRecord | typeof AGENT_CALL
>({
  name: "chat.queue.remove",
  description: "Remove one queued prompt from a chat.",
  input: z.object({ threadId: z.string().min(1), itemId: z.string().min(1) }),
  authorize: (context, input) => authorizePerson(context, input.threadId, "thread.write"),
  run: async (context, input, thread) => {
    if (thread === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["chat.queue.remove"]);

    const removed = await context.queues.remove({
      threadId: input.threadId,
      itemId: input.itemId,
    });

    if (!removed) {
      return refusal("not-found", "That queued prompt is no longer in the queue.");
    }

    return success({ itemId: input.itemId });
  },
  changes: queueChanges,
});

export const reorderChatQueue = defineCapability<
  { threadId: string; ids: string[] },
  { items: ChatQueueItemRecord[] },
  ChatThreadRecord | typeof AGENT_CALL
>({
  name: "chat.queue.reorder",
  description: "Put a chat's queued prompts in the order named, when every prompt is named once.",
  input: z.object({
    threadId: z.string().min(1),
    ids: z.array(z.string().min(1)).min(1).max(QUEUE_MAX_ITEMS),
  }),
  authorize: (context, input) => authorizePerson(context, input.threadId, "thread.write"),
  run: async (context, input, thread) => {
    if (thread === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["chat.queue.reorder"]);

    const items = await context.queues.reorder({
      threadId: input.threadId,
      ids: input.ids,
    });

    if (items === null) {
      return refusal("conflict", "The queue changed. Reload it and try again.");
    }

    return success({ items });
  },
  changes: queueChanges,
});

export const sendChatQueueItemNow = defineCapability<
  { threadId: string; itemId: string },
  { item: ChatQueueItemRecord },
  ChatThreadRecord | typeof AGENT_CALL
>({
  name: "chat.queue.sendNow",
  description: "Move one queued prompt to the front so it is sent next.",
  input: z.object({ threadId: z.string().min(1), itemId: z.string().min(1) }),
  authorize: (context, input) => authorizePerson(context, input.threadId, "thread.write"),
  run: async (context, input, thread) => {
    if (thread === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["chat.queue.sendNow"]);

    const item = await context.queues.sendNow({ threadId: input.threadId, itemId: input.itemId });

    if (item === null) {
      return refusal("not-found", "That queued prompt is no longer in the queue.");
    }

    return success({ item });
  },
  changes: queueChanges,
});

export const resumeChatQueue = defineCapability<
  { threadId: string },
  { paused: false },
  ChatThreadRecord | typeof AGENT_CALL
>({
  name: "chat.queue.resume",
  description: "Start a paused chat queue so its next prompt is sent when the turn ends.",
  input: threadIdInput,
  authorize: (context, input) => authorizePerson(context, input.threadId, "thread.write"),
  run: async (context, input, thread) => {
    if (thread === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["chat.queue.resume"]);

    await context.queues.setPaused({ threadId: input.threadId, paused: false });
    return success({ paused: false as const });
  },
  changes: queueChanges,
});

export const pauseChatQueue = defineCapability<
  { threadId: string },
  { paused: true },
  ChatThreadRecord | typeof AGENT_CALL
>({
  name: "chat.queue.pause",
  description: "Pause a chat queue so it stops sending after the current turn.",
  input: threadIdInput,
  authorize: (context, input) => authorizePerson(context, input.threadId, "thread.write"),
  run: async (context, input, thread) => {
    if (thread === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["chat.queue.pause"]);

    await context.queues.setPaused({ threadId: input.threadId, paused: true });
    return success({ paused: true as const });
  },
  changes: queueChanges,
});
