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
import type { RefusalCode, Result } from "@v2/contracts";

import { capabilityContext } from "./capability-context";
import type { SessionActor } from "./identity/types";

export type QueueOutcome<Value> =
  { state: "ready"; value: Value } | { state: "refused"; code: RefusalCode; message: string };

async function outcome<Output extends Record<string, unknown>>(
  result: Promise<Result<Output>>,
): Promise<QueueOutcome<Output>> {
  const answer = await result;

  return answer.ok
    ? { state: "ready", value: answer }
    : { state: "refused", code: answer.code, message: answer.error };
}

export function listQueue(
  session: SessionActor,
  threadId: string,
): Promise<QueueOutcome<ChatQueueRecord>> {
  return outcome(invoke(listChatQueue, capabilityContext(session), { threadId }));
}

export function addQueueItem(
  session: SessionActor,
  threadId: string,
  text: string,
): Promise<QueueOutcome<{ item: ChatQueueItemRecord }>> {
  return outcome(invoke(addChatQueueItem, capabilityContext(session), { threadId, text }));
}

export function editQueueItem(
  session: SessionActor,
  input: { threadId: string; itemId: string; text: string },
): Promise<QueueOutcome<{ item: ChatQueueItemRecord }>> {
  return outcome(invoke(editChatQueueItem, capabilityContext(session), input));
}

export function removeQueueItem(
  session: SessionActor,
  input: { threadId: string; itemId: string },
): Promise<QueueOutcome<{ itemId: string }>> {
  return outcome(invoke(removeChatQueueItem, capabilityContext(session), input));
}

export function reorderQueue(
  session: SessionActor,
  input: { threadId: string; ids: string[] },
): Promise<QueueOutcome<{ items: ChatQueueItemRecord[] }>> {
  return outcome(invoke(reorderChatQueue, capabilityContext(session), input));
}

export function sendQueueItemNow(
  session: SessionActor,
  input: { threadId: string; itemId: string },
): Promise<QueueOutcome<{ item: ChatQueueItemRecord }>> {
  return outcome(invoke(sendChatQueueItemNow, capabilityContext(session), input));
}

export function resumeQueue(
  session: SessionActor,
  threadId: string,
): Promise<QueueOutcome<{ paused: false }>> {
  return outcome(invoke(resumeChatQueue, capabilityContext(session), { threadId }));
}

export function pauseQueue(
  session: SessionActor,
  threadId: string,
): Promise<QueueOutcome<{ paused: true }>> {
  return outcome(invoke(pauseChatQueue, capabilityContext(session), { threadId }));
}
