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

import { capabilityContext } from "./capability-context";
import type { SessionActor } from "./identity/types";
import { capabilityOutcome, type ServerOutcome } from "./outcome";

export function listComments(
  session: SessionActor,
  threadId: string,
): Promise<ServerOutcome<{ comments: CommentRecord[] }>> {
  return capabilityOutcome(invoke(commentList, capabilityContext(session), { threadId }));
}

export function listThreads(
  session: SessionActor,
  input: { workspaceId: string; surface?: "document" | "canvas" },
): Promise<ServerOutcome<{ threads: CommentThreadWithComments[] }>> {
  return capabilityOutcome(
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
): Promise<ServerOutcome<{ thread: CommentThreadRecord; comment: { id: string; body: string } }>> {
  return capabilityOutcome(invoke(commentThreadCreate, capabilityContext(session), input));
}

export function resolveThread(
  session: SessionActor,
  input: { threadId: string; resolved: boolean },
): Promise<ServerOutcome<{ thread: CommentThreadRecord | null }>> {
  return capabilityOutcome(invoke(commentThreadResolve, capabilityContext(session), input));
}

export function deleteThread(
  session: SessionActor,
  threadId: string,
): Promise<ServerOutcome<{ deleted: boolean }>> {
  return capabilityOutcome(invoke(commentThreadDelete, capabilityContext(session), { threadId }));
}

export function reply(
  session: SessionActor,
  input: { threadId: string; body: string },
): Promise<ServerOutcome<{ comment: CommentRecord }>> {
  return capabilityOutcome(invoke(commentReply, capabilityContext(session), input));
}

export function editComment(
  session: SessionActor,
  input: { commentId: string; body: string },
): Promise<ServerOutcome<{ comment: CommentRecord | null }>> {
  return capabilityOutcome(invoke(commentEdit, capabilityContext(session), input));
}

export function deleteComment(
  session: SessionActor,
  commentId: string,
): Promise<ServerOutcome<{ deleted: boolean }>> {
  return capabilityOutcome(invoke(commentDelete, capabilityContext(session), { commentId }));
}
