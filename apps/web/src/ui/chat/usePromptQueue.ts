import { CHANGE_KEYS } from "@v2/contracts";
import { useCallback, useEffect, useRef, useState } from "react";

import type { ChatSurfaceContext } from "./chat-context";

import {
  addQueuePrompt,
  editQueuePrompt,
  fetchQueue,
  pauseQueuePrompts,
  removeQueuePrompt,
  reorderQueuePrompts,
  resumeQueuePrompts,
  sendQueuePromptNow,
} from "@/src/ui/agent/chat-client";
import type { ChatQueueItem } from "@/src/ui/agent/chat-client";
import { useLiveData } from "@/src/ui/changes/ChangesProvider";

export function usePromptQueue({
  selectedId,
  streaming,
  surfaceContextRef,
  sendText,
  clearAlerts,
  endStream,
  setComposerNotice,
}: {
  selectedId: string | null;
  streaming: boolean;
  surfaceContextRef: { current: ChatSurfaceContext | null };
  sendText: (text: string, threadId: string, context: ChatSurfaceContext | null) => Promise<void>;
  clearAlerts: () => void;
  endStream: () => Promise<void>;
  setComposerNotice: (message: string | null) => void;
}) {
  const [queue, setQueue] = useState<{
    threadId: string | null;
    items: ChatQueueItem[];
    paused: boolean;
  }>({ threadId: null, items: [], paused: false });
  const queueRef = useRef(queue);
  const queueThreadRef = useRef<string | null>(null);
  const applyQueue = useCallback(
    (threadId: string, next: { paused: boolean; items: ChatQueueItem[] }) => {
      if (queueThreadRef.current !== threadId) return;
      const value = { threadId, ...next };
      queueRef.current = value;
      setQueue(value);
    },
    [],
  );

  const syncQueue = useCallback(
    async (threadId: string, pauseOnOpen: boolean) => {
      const answer = await fetchQueue(threadId);
      if ("error" in answer) return;

      let paused = answer.paused;
      if (pauseOnOpen && answer.items.length > 0 && !paused) {
        const result = await pauseQueuePrompts(threadId);
        if (!("error" in result)) paused = true;
      }

      applyQueue(threadId, { paused, items: answer.items });
    },
    [applyQueue],
  );

  const pauseQueueIfItems = useCallback(
    async (threadId: string) => {
      const current = queueRef.current.threadId === threadId ? queueRef.current : null;
      if (current !== null && current.items.length === 0) return;

      const result = await pauseQueuePrompts(threadId);
      if ("error" in result) return;
      applyQueue(threadId, {
        paused: true,
        items: current?.items ?? [],
      });
    },
    [applyQueue],
  );

  useEffect(() => {
    queueThreadRef.current = selectedId;
    if (selectedId === null) return;

    void syncQueue(selectedId, true);
  }, [selectedId, syncQueue]);

  const currentQueueFor = useCallback((threadId: string) => {
    return queueRef.current.threadId === threadId
      ? queueRef.current
      : { threadId, items: [], paused: false };
  }, []);

  const addQueuedPrompt = useCallback(
    async (text: string): Promise<boolean> => {
      if (selectedId === null) return false;

      const answer = await addQueuePrompt(selectedId, text);
      if ("error" in answer) {
        setComposerNotice(answer.error);
        return false;
      }

      const current = currentQueueFor(selectedId);
      applyQueue(selectedId, {
        paused: current.paused,
        items: [...current.items, answer.item],
      });
      return true;
    },
    [applyQueue, currentQueueFor, selectedId, setComposerNotice],
  );

  const sendQueuedItem = useCallback(
    async (item: ChatQueueItem, threadId: string): Promise<void> => {
      const removed = await removeQueuePrompt(threadId, item.id);
      if ("error" in removed) {
        setComposerNotice(removed.error);
        return;
      }

      const current = currentQueueFor(threadId);
      const remaining = current.items.filter((one) => one.id !== item.id);
      applyQueue(threadId, {
        paused: remaining.length === 0 ? false : current.paused,
        items: remaining,
      });
      clearAlerts();
      await sendText(item.text, threadId, surfaceContextRef.current);
    },
    [applyQueue, clearAlerts, currentQueueFor, sendText, setComposerNotice, surfaceContextRef],
  );

  const editQueuedPrompt = useCallback(
    async (itemId: string, text: string): Promise<void> => {
      if (selectedId === null) return;

      const answer = await editQueuePrompt(selectedId, itemId, text);
      if ("error" in answer) {
        setComposerNotice(answer.error);
        return;
      }

      const current = currentQueueFor(selectedId);
      applyQueue(selectedId, {
        paused: current.paused,
        items: current.items.map((one) => (one.id === itemId ? answer.item : one)),
      });
    },
    [applyQueue, currentQueueFor, selectedId, setComposerNotice],
  );

  const removeQueuedPrompt = useCallback(
    async (itemId: string): Promise<void> => {
      if (selectedId === null) return;

      const answer = await removeQueuePrompt(selectedId, itemId);
      if ("error" in answer) {
        setComposerNotice(answer.error);
        return;
      }

      const current = currentQueueFor(selectedId);
      const remaining = current.items.filter((one) => one.id !== itemId);
      applyQueue(selectedId, {
        paused: remaining.length === 0 ? false : current.paused,
        items: remaining,
      });
    },
    [applyQueue, currentQueueFor, selectedId, setComposerNotice],
  );

  const reorderQueuedPrompts = useCallback(
    async (ids: string[]): Promise<void> => {
      if (selectedId === null) return;

      const answer = await reorderQueuePrompts(selectedId, ids);
      if ("error" in answer) {
        setComposerNotice(answer.error);
        return;
      }

      const current = currentQueueFor(selectedId);
      applyQueue(selectedId, { paused: current.paused, items: answer.items });
    },
    [applyQueue, currentQueueFor, selectedId, setComposerNotice],
  );

  const resumeQueue = useCallback(async (): Promise<void> => {
    if (selectedId === null) return;

    const result = await resumeQueuePrompts(selectedId);
    if ("error" in result) {
      setComposerNotice(result.error);
      return;
    }

    const fresh = await fetchQueue(selectedId);
    if ("error" in fresh) return;

    applyQueue(selectedId, { paused: false, items: fresh.items });
    if (!streaming) {
      const next = fresh.items[0];
      if (next !== undefined) await sendQueuedItem(next, selectedId);
    }
  }, [applyQueue, selectedId, sendQueuedItem, setComposerNotice, streaming]);

  const sendQueuedNow = useCallback(
    async (itemId: string): Promise<void> => {
      if (selectedId === null) return;

      const answer = await sendQueuePromptNow(selectedId, itemId);
      if ("error" in answer) {
        setComposerNotice(answer.error);
        return;
      }

      const current = currentQueueFor(selectedId);
      const rest = current.items.filter((one) => one.id !== answer.item.id);
      applyQueue(selectedId, { paused: current.paused, items: [answer.item, ...rest] });

      if (streaming) await endStream();
      await sendQueuedItem(answer.item, selectedId);
    },
    [
      applyQueue,
      currentQueueFor,
      endStream,
      selectedId,
      sendQueuedItem,
      setComposerNotice,
      streaming,
    ],
  );

  const reconcileQueue = useCallback(
    async (threadId: string, outcome: "finished" | "error"): Promise<void> => {
      if (queueThreadRef.current !== threadId) return;

      if (outcome === "error") {
        await pauseQueueIfItems(threadId);
        return;
      }

      const answer = await fetchQueue(threadId);
      if ("error" in answer) return;
      applyQueue(threadId, { paused: answer.paused, items: answer.items });
      if (answer.paused) return;

      const next = answer.items[0];
      if (next !== undefined) await sendQueuedItem(next, threadId);
    },
    [applyQueue, pauseQueueIfItems, sendQueuedItem],
  );

  useLiveData(
    [CHANGE_KEYS.queue],
    async () => {
      const threadId = queueThreadRef.current;
      if (threadId === null) return null;
      await syncQueue(threadId, false);
      return null;
    },
    [],
    { initial: false },
  );

  return {
    queueItems: queue.threadId === selectedId ? queue.items : [],
    queuePaused: queue.threadId === selectedId ? queue.paused : false,
    addQueuedPrompt,
    editQueuedPrompt,
    removeQueuedPrompt,
    reorderQueuedPrompts,
    resumeQueue,
    sendQueuedNow,
    pauseQueueIfItems,
    reconcileQueue,
  };
}
