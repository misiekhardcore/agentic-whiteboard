"use client";

import { useSyncExternalStore } from "react";

import {
  getCommentStoreSnapshot,
  subscribeCommentStore,
  type CommentAnchorState,
} from "./comment-store";

export function useCommentAnchorStates(): Record<string, CommentAnchorState> {
  const snapshot = useSyncExternalStore(
    subscribeCommentStore,
    getCommentStoreSnapshot,
    getCommentStoreSnapshot,
  );
  return snapshot.threadStates;
}
