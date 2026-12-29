"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

import {
  getCommentStoreSnapshot,
  setActiveCommentThread,
  subscribeCommentStore,
} from "./comment-store";

export function useCommentFocus(follow?: (threadId: string) => void) {
  const snapshot = useSyncExternalStore(
    subscribeCommentStore,
    getCommentStoreSnapshot,
    getCommentStoreSnapshot,
  );
  const followRef = useRef(follow);

  useEffect(() => {
    followRef.current = follow;
  });

  useEffect(() => {
    if (snapshot.focus.nonce === 0 || snapshot.focus.threadId === null) return;
    followRef.current?.(snapshot.focus.threadId);
  }, [snapshot.focus.nonce, snapshot.focus.threadId]);

  return { activeThreadId: snapshot.activeThreadId, setActiveThreadId: setActiveCommentThread };
}
