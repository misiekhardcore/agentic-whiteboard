"use client";

import { useState } from "react";

import { focusCommentThread } from "./comment-store";

import { createCommentAction } from "@/app/(app)/workspaces/[id]/comment-actions";
import { useChangesDispatch } from "@/src/ui/changes/ChangesProvider";

export type CommentAnchorInput = {
  blockId?: string | null;
  anchorStart?: string | null;
  anchorEnd?: string | null;
  shapeId?: string | null;
  anchorX?: number | null;
  anchorY?: number | null;
  anchorQuote: string;
};

export function useCommentDraft(
  workspaceId: string,
  surface: "document" | "canvas",
  reload: () => void,
) {
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const dispatchChanges = useChangesDispatch();

  function reset() {
    setBody("");
    setError(null);
  }

  async function submit(anchor: CommentAnchorInput): Promise<boolean> {
    const text = body.trim();
    if (text.length === 0) return false;
    const outcome = await createCommentAction({ workspaceId, surface, ...anchor, body: text });
    if (!outcome.ok) {
      setError(outcome.error);
      return false;
    }
    reset();
    reload();
    dispatchChanges(["comments"]);
    focusCommentThread(outcome.threadId);
    return true;
  }

  return { body, setBody, error, setError, reset, submit };
}
