"use client";

import { useCallback, useEffect, useState } from "react";

import { apiClient, apiOutcome } from "@/src/api/client";
import { useDataChanges } from "@/src/ui/changes/ChangesProvider";

export type CommentRecord = {
  id: string;
  threadId: string;
  authorUserId: string;
  body: string;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CommentThreadRecord = {
  id: string;
  organizationId: string;
  workspaceId: string;
  surface: string;
  blockId: string | null;
  anchorStart: string | null;
  anchorEnd: string | null;
  shapeId: string | null;
  anchorX: number | null;
  anchorY: number | null;
  anchorQuote: string;
  resolvedAt: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
};

export type ThreadWithComments = {
  thread: CommentThreadRecord;
  comments: CommentRecord[];
};

export function useComments(workspaceId: string, surface: "document" | "canvas") {
  const [threads, setThreads] = useState<CommentThreadRecord[]>([]);
  const [commentsByThread, setCommentsByThread] = useState<Record<string, CommentRecord[]>>({});
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const outcome = await apiOutcome(
      () =>
        apiClient().api.comments.threads.$get({
          query: { workspaceId, surface },
        }),
      (body) => {
        const record = body as { threads?: unknown } | null;
        return Array.isArray(record?.threads)
          ? { threads: record.threads as CommentThreadRecord[] }
          : null;
      },
      "Could not load comments.",
    );
    if (!outcome.ok) return;
    setThreads(outcome.threads);
    const entries = await Promise.all(
      outcome.threads.map(async (thread) => {
        const cOutcome = await apiOutcome(
          () =>
            apiClient().api.comments.threads[":threadId"].comments.$get({
              param: { threadId: thread.id },
            }),
          (body) => {
            const record = body as { comments?: unknown } | null;
            return Array.isArray(record?.comments)
              ? { comments: record.comments as CommentRecord[] }
              : null;
          },
          "Could not load comments.",
        );
        return [thread.id, cOutcome.ok ? cOutcome.comments : []] as const;
      }),
    );
    setCommentsByThread(Object.fromEntries(entries));
    setLoading(false);
  }, [workspaceId, surface]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useDataChanges(["comments"], () => {
    void load();
  });

  return { threads, commentsByThread, loading, reload: load };
}
