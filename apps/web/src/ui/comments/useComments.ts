"use client";

import type { CommentRecord, CommentThreadRecord } from "@v2/capabilities";
import { isRecord } from "@v2/contracts";
import { useCallback } from "react";

import { apiClient, apiOutcome } from "@/src/api/client";
import { useLiveData } from "@/src/ui/changes/ChangesProvider";

type CommentThreads = {
  threads: CommentThreadRecord[];
  commentsByThread: Record<string, CommentRecord[]>;
};

function readThreads(body: unknown): { threads: CommentThreadRecord[] } | null {
  if (!isRecord(body) || !Array.isArray(body.threads)) return null;
  return { threads: body.threads as CommentThreadRecord[] };
}

function readComments(body: unknown): { comments: CommentRecord[] } | null {
  if (!isRecord(body) || !Array.isArray(body.comments)) return null;
  return { comments: body.comments as CommentRecord[] };
}

async function commentsOfThread(threadId: string): Promise<CommentRecord[]> {
  const outcome = await apiOutcome(
    () => apiClient().api.comments.threads[":threadId"].comments.$get({ param: { threadId } }),
    readComments,
    "Could not load comments.",
  );
  return outcome.ok ? outcome.comments : [];
}

export function useComments(workspaceId: string, surface: "document" | "canvas") {
  const load = useCallback(async (): Promise<CommentThreads | null> => {
    const outcome = await apiOutcome(
      () => apiClient().api.comments.threads.$get({ query: { workspaceId, surface } }),
      readThreads,
      "Could not load comments.",
    );
    if (!outcome.ok) return null;
    const entries = await Promise.all(
      outcome.threads.map(
        async (thread) => [thread.id, await commentsOfThread(thread.id)] as const,
      ),
    );
    return { threads: outcome.threads, commentsByThread: Object.fromEntries(entries) };
  }, [workspaceId, surface]);
  const { data, reload } = useLiveData<CommentThreads>(["comments"], load);

  return {
    threads: data?.threads ?? [],
    commentsByThread: data?.commentsByThread ?? {},
    loading: data === null,
    reload,
  };
}
