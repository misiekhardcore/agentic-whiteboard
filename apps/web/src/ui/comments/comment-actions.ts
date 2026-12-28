"use client";

import { apiClient, apiOutcome } from "@/src/api/client";

export async function replyToThread(threadId: string, body: string) {
  return apiOutcome(
    () =>
      apiClient().api.comments.threads[":threadId"].replies.$post({
        param: { threadId },
        json: { body },
      }),
    (value) => (value && typeof value === "object" ? (value as Record<string, unknown>) : null),
    "Could not reply.",
  );
}

export async function resolveThread(threadId: string, resolved: boolean) {
  return apiOutcome(
    () =>
      apiClient().api.comments.threads[":threadId"].resolve.$post({
        param: { threadId },
        json: { resolved },
      }),
    (value) => (value && typeof value === "object" ? (value as Record<string, unknown>) : null),
    "Could not resolve.",
  );
}

export async function deleteThread(threadId: string) {
  return apiOutcome(
    () => apiClient().api.comments.threads[":threadId"].$delete({ param: { threadId } }),
    (value) => (value && typeof value === "object" ? (value as Record<string, unknown>) : null),
    "Could not delete.",
  );
}

export async function editComment(commentId: string, body: string) {
  return apiOutcome(
    () =>
      apiClient().api.comments.comments[":commentId"].$patch({
        param: { commentId },
        json: { body },
      }),
    (value) => (value && typeof value === "object" ? (value as Record<string, unknown>) : null),
    "Could not edit.",
  );
}

export async function deleteComment(commentId: string) {
  return apiOutcome(
    () => apiClient().api.comments.comments[":commentId"].$delete({ param: { commentId } }),
    (value) => (value && typeof value === "object" ? (value as Record<string, unknown>) : null),
    "Could not delete.",
  );
}
