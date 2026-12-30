"use server";

import { revalidatePath } from "next/cache";

import { routes } from "@/src/routes";
import {
  createThread,
  deleteComment,
  deleteThread,
  editComment,
  reply,
  resolveThread,
} from "@/src/server/comment-threads";
import { requireActor } from "@/src/server/identity/actor";

export type CommentActionResult = { ok: true } | { ok: false; error: string };
export type CreateCommentResult = { ok: true; threadId: string } | { ok: false; error: string };

type ThreadInput = {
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

export async function createCommentAction(input: ThreadInput): Promise<CreateCommentResult> {
  const session = await requireActor();
  if (session === null) return { ok: false, error: "Sign in to add a comment." };

  const outcome = await createThread(session, input);
  if (outcome.state === "refused") return { ok: false, error: outcome.message };

  revalidatePath(routes.workspace(input.workspaceId));
  return { ok: true, threadId: outcome.value.thread.id };
}

export async function replyCommentAction(
  workspaceId: string,
  threadId: string,
  body: string,
): Promise<CommentActionResult> {
  const session = await requireActor();
  if (session === null) return { ok: false, error: "Sign in to reply." };

  const outcome = await reply(session, { threadId, body });
  if (outcome.state === "refused") return { ok: false, error: outcome.message };

  revalidatePath(routes.workspace(workspaceId));
  return { ok: true };
}

export async function resolveCommentThreadAction(
  workspaceId: string,
  threadId: string,
  resolved: boolean,
): Promise<CommentActionResult> {
  const session = await requireActor();
  if (session === null) return { ok: false, error: "Sign in to resolve." };

  const outcome = await resolveThread(session, { threadId, resolved });
  if (outcome.state === "refused") return { ok: false, error: outcome.message };

  revalidatePath(routes.workspace(workspaceId));
  return { ok: true };
}

export async function deleteCommentThreadAction(
  workspaceId: string,
  threadId: string,
): Promise<CommentActionResult> {
  const session = await requireActor();
  if (session === null) return { ok: false, error: "Sign in to delete." };

  const outcome = await deleteThread(session, threadId);
  if (outcome.state === "refused") return { ok: false, error: outcome.message };

  revalidatePath(routes.workspace(workspaceId));
  return { ok: true };
}

export async function editCommentAction(
  workspaceId: string,
  commentId: string,
  body: string,
): Promise<CommentActionResult> {
  const session = await requireActor();
  if (session === null) return { ok: false, error: "Sign in to edit." };

  const outcome = await editComment(session, { commentId, body });
  if (outcome.state === "refused") return { ok: false, error: outcome.message };

  revalidatePath(routes.workspace(workspaceId));
  return { ok: true };
}

export async function deleteCommentAction(
  workspaceId: string,
  commentId: string,
): Promise<CommentActionResult> {
  const session = await requireActor();
  if (session === null) return { ok: false, error: "Sign in to delete." };

  const outcome = await deleteComment(session, commentId);
  if (outcome.state === "refused") return { ok: false, error: outcome.message };

  revalidatePath(routes.workspace(workspaceId));
  return { ok: true };
}
