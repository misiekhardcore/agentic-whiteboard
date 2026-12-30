import {
  addChatQueueItem,
  editChatQueueItem,
  invoke,
  listChatQueue,
  pauseChatQueue,
  removeChatQueueItem,
  reorderChatQueue,
  resumeChatQueue,
  sendChatQueueItemNow,
} from "@v2/capabilities";
import type { ChatQueueItemRecord, ChatQueueRecord } from "@v2/capabilities";

import { capabilityContext } from "./capability-context";
import type { SessionActor } from "./identity/types";
import { capabilityOutcome, type ServerOutcome } from "./outcome";

export function listQueue(
  session: SessionActor,
  threadId: string,
): Promise<ServerOutcome<ChatQueueRecord>> {
  return capabilityOutcome(invoke(listChatQueue, capabilityContext(session), { threadId }));
}

export function addQueueItem(
  session: SessionActor,
  threadId: string,
  text: string,
): Promise<ServerOutcome<{ item: ChatQueueItemRecord }>> {
  return capabilityOutcome(
    invoke(addChatQueueItem, capabilityContext(session), { threadId, text }),
  );
}

export function editQueueItem(
  session: SessionActor,
  input: { threadId: string; itemId: string; text: string },
): Promise<ServerOutcome<{ item: ChatQueueItemRecord }>> {
  return capabilityOutcome(invoke(editChatQueueItem, capabilityContext(session), input));
}

export function removeQueueItem(
  session: SessionActor,
  input: { threadId: string; itemId: string },
): Promise<ServerOutcome<{ itemId: string }>> {
  return capabilityOutcome(invoke(removeChatQueueItem, capabilityContext(session), input));
}

export function reorderQueue(
  session: SessionActor,
  input: { threadId: string; ids: string[] },
): Promise<ServerOutcome<{ items: ChatQueueItemRecord[] }>> {
  return capabilityOutcome(invoke(reorderChatQueue, capabilityContext(session), input));
}

export function sendQueueItemNow(
  session: SessionActor,
  input: { threadId: string; itemId: string },
): Promise<ServerOutcome<{ item: ChatQueueItemRecord }>> {
  return capabilityOutcome(invoke(sendChatQueueItemNow, capabilityContext(session), input));
}

export function resumeQueue(
  session: SessionActor,
  threadId: string,
): Promise<ServerOutcome<{ paused: false }>> {
  return capabilityOutcome(invoke(resumeChatQueue, capabilityContext(session), { threadId }));
}

export function pauseQueue(
  session: SessionActor,
  threadId: string,
): Promise<ServerOutcome<{ paused: true }>> {
  return capabilityOutcome(invoke(pauseChatQueue, capabilityContext(session), { threadId }));
}
