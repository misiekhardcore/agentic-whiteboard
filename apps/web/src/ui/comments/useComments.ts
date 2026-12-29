"use client";

import type {
  CommentRecord,
  CommentThreadRecord,
  CommentThreadWithComments,
} from "@v2/capabilities";
import { isRecord } from "@v2/contracts";
import { useCallback } from "react";

import { apiClient, apiOutcome } from "@/src/api/client";
import { useLiveData } from "@/src/ui/changes/ChangesProvider";

type CommentThreads = {
  threads: CommentThreadRecord[];
  commentsByThread: Record<string, CommentRecord[]>;
};

function readThreads(body: unknown): { threads: CommentThreadWithComments[] } | null {
  if (!isRecord(body) || !Array.isArray(body.threads)) return null;
  return { threads: body.threads as CommentThreadWithComments[] };
}

export function useComments(workspaceId: string, surface: "document" | "canvas") {
  const load = useCallback(async (): Promise<CommentThreads | null> => {
    const outcome = await apiOutcome(
      () => apiClient().api.comments.threads.$get({ query: { workspaceId, surface } }),
      readThreads,
      "Could not load comments.",
    );
    if (!outcome.ok) return null;
    return {
      threads: outcome.threads,
      commentsByThread: Object.fromEntries(
        outcome.threads.map((thread) => [thread.id, thread.comments] as const),
      ),
    };
  }, [workspaceId, surface]);
  const { data, reload } = useLiveData<CommentThreads>(["comments"], load);

  return {
    threads: data?.threads ?? [],
    commentsByThread: data?.commentsByThread ?? {},
    loading: data === null,
    reload,
  };
}
