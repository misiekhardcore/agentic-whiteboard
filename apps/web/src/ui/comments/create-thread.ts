"use client";

import { apiClient, apiOutcome } from "@/src/api/client";

export async function postCommentThread(json: Record<string, unknown>) {
  return apiOutcome(
    () => apiClient().api.comments.threads.$post({ json }),
    (body) => (body && typeof body === "object" ? (body as { thread?: { id?: string } }) : null),
    "Could not add the comment.",
  );
}
