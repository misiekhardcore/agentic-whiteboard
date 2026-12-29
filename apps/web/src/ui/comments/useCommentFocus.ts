"use client";

import { useEffect, useState } from "react";

import { onCommentFocus } from "./events";

export function useCommentFocus(follow?: (threadId: string) => void) {
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);

  useEffect(
    () =>
      onCommentFocus((threadId) => {
        setActiveThreadId(threadId);
        follow?.(threadId);
      }),
    [follow],
  );

  return { activeThreadId, setActiveThreadId };
}
