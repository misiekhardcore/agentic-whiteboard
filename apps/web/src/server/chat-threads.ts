import {
  archiveChatThread,
  branchChatThread,
  createChatThread,
  deleteChatThread,
  invoke,
  listChatThreads,
  readChatThread,
  renameChatThread,
  restoreChatThread,
} from "@v2/capabilities";
import type { ChatThreadPage, ChatThreadSummary, RefusalCode, Result } from "@v2/contracts";

import { capabilityContext } from "./capability-context";
import type { SessionActor } from "./identity/types";

export type ThreadOutcome<Value> =
  { state: "ready"; value: Value } | { state: "refused"; code: RefusalCode; message: string };

async function outcome<Output extends Record<string, unknown>>(
  result: Promise<Result<Output>>,
): Promise<ThreadOutcome<Output>> {
  const answer = await result;

  return answer.ok
    ? { state: "ready", value: answer }
    : { state: "refused", code: answer.code, message: answer.error };
}

export function createThread(
  session: SessionActor,
  workspaceId: string | null,
): Promise<ThreadOutcome<{ thread: ChatThreadSummary }>> {
  return outcome(invoke(createChatThread, capabilityContext(session), { workspaceId }));
}

export function branchThread(
  session: SessionActor,
  input: { threadId: string; messageId: string; workspaceId: string | null },
): Promise<ThreadOutcome<{ thread: ChatThreadSummary }>> {
  return outcome(invoke(branchChatThread, capabilityContext(session), input));
}

export function listThreads(
  session: SessionActor,
  input: { includeArchived: boolean; limit?: number; cursor?: string },
): Promise<ThreadOutcome<ChatThreadPage>> {
  return outcome(invoke(listChatThreads, capabilityContext(session), input));
}

export function readThreadSummary(
  session: SessionActor,
  threadId: string,
): Promise<ThreadOutcome<{ thread: ChatThreadSummary }>> {
  return outcome(invoke(readChatThread, capabilityContext(session), { threadId }));
}

export function renameThread(
  session: SessionActor,
  threadId: string,
  title: string,
): Promise<ThreadOutcome<{ thread: ChatThreadSummary }>> {
  return outcome(invoke(renameChatThread, capabilityContext(session), { threadId, title }));
}

export function archiveThread(
  session: SessionActor,
  threadId: string,
): Promise<ThreadOutcome<{ thread: ChatThreadSummary }>> {
  return outcome(invoke(archiveChatThread, capabilityContext(session), { threadId }));
}

export function restoreThread(
  session: SessionActor,
  threadId: string,
): Promise<ThreadOutcome<{ thread: ChatThreadSummary }>> {
  return outcome(invoke(restoreChatThread, capabilityContext(session), { threadId }));
}

export function deleteThread(
  session: SessionActor,
  threadId: string,
): Promise<ThreadOutcome<{ threadId: string; deleted: true }>> {
  return outcome(invoke(deleteChatThread, capabilityContext(session), { threadId }));
}
