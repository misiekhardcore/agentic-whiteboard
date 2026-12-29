import {
  commentDelete,
  commentEdit,
  commentList,
  commentReply,
  commentThreadCreate,
  commentThreadDelete,
  commentThreadList,
  commentThreadResolve,
  invoke,
} from "@v2/capabilities";
import type {
  CommentRecord,
  CommentThreadRecord,
  CommentThreadWithComments,
} from "@v2/capabilities";
import type { RefusalCode, Result } from "@v2/contracts";

import { capabilityContext } from "./capability-context";
import type { SessionActor } from "./identity/types";

export type CommentOutcome<Value> =
  { state: "ready"; value: Value } | { state: "refused"; code: RefusalCode; message: string };

async function outcome<Output extends Record<string, unknown>>(
  result: Promise<Result<Output>>,
): Promise<CommentOutcome<Output>> {
  const answer = await result;
  return answer.ok
    ? { state: "ready", value: answer }
    : { state: "refused", code: answer.code, message: answer.error };
}

export function listComments(
  session: SessionActor,
  threadId: string,
): Promise<CommentOutcome<{ comments: CommentRecord[] }>> {
  return outcome(invoke(commentList, capabilityContext(session), { threadId }));
}

export function listThreads(
  session: SessionActor,
  input: { workspaceId: string; surface?: "document" | "canvas" },
): Promise<CommentOutcome<{ threads: CommentThreadWithComments[] }>> {
  return outcome(
    invoke(commentThreadList, capabilityContext(session), {
      workspaceId: input.workspaceId,
      surface: input.surface,
    }),
  );
}

export function createThread(
  session: SessionActor,
  input: {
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
  },
): Promise<CommentOutcome<{ thread: CommentThreadRecord; comment: { id: string; body: string } }>> {
  return outcome(invoke(commentThreadCreate, capabilityContext(session), input));
}

export function resolveThread(
  session: SessionActor,
  input: { threadId: string; resolved: boolean },
): Promise<CommentOutcome<{ thread: CommentThreadRecord | null }>> {
  return outcome(invoke(commentThreadResolve, capabilityContext(session), input));
}

export function deleteThread(
  session: SessionActor,
  threadId: string,
): Promise<CommentOutcome<{ deleted: boolean }>> {
  return outcome(invoke(commentThreadDelete, capabilityContext(session), { threadId }));
}

export function reply(
  session: SessionActor,
  input: { threadId: string; body: string },
): Promise<CommentOutcome<{ comment: CommentRecord }>> {
  return outcome(invoke(commentReply, capabilityContext(session), input));
}

export function editComment(
  session: SessionActor,
  input: { commentId: string; body: string },
): Promise<CommentOutcome<{ comment: CommentRecord | null }>> {
  return outcome(invoke(commentEdit, capabilityContext(session), input));
}

export function deleteComment(
  session: SessionActor,
  commentId: string,
): Promise<CommentOutcome<{ deleted: boolean }>> {
  return outcome(invoke(commentDelete, capabilityContext(session), { commentId }));
}
