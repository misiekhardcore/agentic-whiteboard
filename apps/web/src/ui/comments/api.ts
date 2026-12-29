"use client";

import { isRecord } from "@v2/contracts";

import { apiClient, apiOutcome } from "@/src/api/client";

export type CommentThreadBody = {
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

function readRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}

function mutate(call: () => Promise<Response>, fallback: string) {
  return apiOutcome(call, readRecord, fallback);
}

export function postCommentThread(json: CommentThreadBody) {
  return apiOutcome(
    () => apiClient().api.comments.threads.$post({ json }),
    (body) => {
      if (!isRecord(body) || !isRecord(body.thread) || typeof body.thread.id !== "string") {
        return null;
      }
      return { thread: { id: body.thread.id } };
    },
    "Could not add the comment.",
  );
}

export function replyToThread(threadId: string, body: string) {
  return mutate(
    () =>
      apiClient().api.comments.threads[":threadId"].replies.$post({
        param: { threadId },
        json: { body },
      }),
    "Could not reply.",
  );
}

export function resolveThread(threadId: string, resolved: boolean) {
  return mutate(
    () =>
      apiClient().api.comments.threads[":threadId"].resolve.$post({
        param: { threadId },
        json: { resolved },
      }),
    "Could not resolve.",
  );
}

export function deleteThread(threadId: string) {
  return mutate(
    () => apiClient().api.comments.threads[":threadId"].$delete({ param: { threadId } }),
    "Could not delete.",
  );
}

export function editComment(commentId: string, body: string) {
  return mutate(
    () =>
      apiClient().api.comments.comments[":commentId"].$patch({
        param: { commentId },
        json: { body },
      }),
    "Could not edit.",
  );
}

export function deleteComment(commentId: string) {
  return mutate(
    () => apiClient().api.comments.comments[":commentId"].$delete({ param: { commentId } }),
    "Could not delete.",
  );
}
