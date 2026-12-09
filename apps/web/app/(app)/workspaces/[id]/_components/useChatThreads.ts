import type { AgentThread, ChatThreadSummary } from "@v2/contracts";
import { useCallback, useEffect, useReducer, useRef } from "react";

import { chatThreadsReducer, initialChatThreadsState } from "./chat-threads-state";
import { activeThreads, nextThreadId } from "./thread-list";

import {
  changeThread,
  fetchThread,
  fetchThreads,
  newThread,
  removeThread,
  renameThread,
} from "@/src/ui/agent/chat-client";

export function useChatThreads({
  workspaceId,
  showThread,
  clearThread,
}: {
  workspaceId?: string;
  showThread: (thread: AgentThread) => void;
  clearThread: () => void;
}) {
  const [state, dispatch] = useReducer(chatThreadsReducer, initialChatThreadsState);
  const choseChat = useRef(false);

  const openThread = useCallback(
    async (threadId: string) => {
      dispatch({ type: "opening", threadId });

      const thread = await fetchThread(threadId);
      if ("error" in thread) {
        dispatch({ type: "open-failed", message: thread.error });
        return;
      }

      dispatch({ type: "opened" });
      showThread(thread);
    },
    [showThread],
  );

  const reloadThreads = useCallback(async (): Promise<ChatThreadSummary[]> => {
    const answer = await fetchThreads();

    if ("error" in answer) {
      dispatch({ type: "list-failed", message: answer.error });
      return [];
    }

    dispatch({ type: "list-loaded", threads: answer.threads });
    return answer.threads;
  }, []);

  useEffect(() => {
    let active = true;

    void fetchThreads().then((answer) => {
      if (!active || choseChat.current) return;

      if ("error" in answer) {
        dispatch({ type: "list-failed", message: answer.error });
        return;
      }

      dispatch({ type: "list-loaded", threads: answer.threads });

      const first = activeThreads(answer.threads)[0];
      if (first === undefined) {
        dispatch({ type: "idle" });
        return;
      }

      void openThread(first.id);
    });

    return () => {
      active = false;
    };
  }, [openThread]);

  const load = useCallback(async () => {
    const threadId = state.selectedId;
    if (threadId === null) return;

    const thread = await fetchThread(threadId);
    if ("error" in thread) {
      dispatch({ type: "open-failed", message: thread.error });
      return;
    }

    dispatch({ type: "opened" });
    showThread(thread);
  }, [showThread, state.selectedId]);

  const createThread = useCallback(async (): Promise<boolean> => {
    choseChat.current = true;

    const answer = await newThread(workspaceId);
    if ("error" in answer) {
      dispatch({ type: "notice", message: answer.error });
      return false;
    }

    dispatch({ type: "created", thread: answer.thread });
    clearThread();
    return true;
  }, [clearThread, workspaceId]);

  const startNewChat = useCallback(async () => {
    await createThread();
  }, [createThread]);

  const saveRename = useCallback(async () => {
    const threadId = state.selectedId;
    const title = state.titleDraft.trim();
    if (threadId === null || title.length === 0) return;

    const answer = await renameThread(threadId, title);
    if ("error" in answer) {
      dispatch({ type: "notice", message: answer.error });
      return;
    }

    dispatch({ type: "renamed", thread: answer.thread });
  }, [state.selectedId, state.titleDraft]);

  const setArchived = useCallback(
    async (threadId: string, archived: boolean) => {
      const answer = await changeThread(threadId, archived ? "archive" : "restore");
      if ("error" in answer) {
        dispatch({ type: "notice", message: answer.error });
        return;
      }

      const threads = await reloadThreads();
      dispatch({ type: "notice", message: null });

      if (!archived || threadId !== state.selectedId) return;

      const remaining = nextThreadId(threads, threadId);
      if (remaining === null) {
        dispatch({ type: "cleared" });
        clearThread();
        return;
      }

      await openThread(remaining);
    },
    [clearThread, openThread, reloadThreads, state.selectedId],
  );

  const removeSelected = useCallback(async () => {
    const threadId = state.selectedId;
    if (threadId === null) return;

    const answer = await removeThread(threadId);
    if ("error" in answer) {
      dispatch({ type: "notice", message: answer.error });
      dispatch({ type: "delete-cancelled" });
      return;
    }

    const threads = await reloadThreads();
    dispatch({ type: "delete-cancelled" });

    const remaining = nextThreadId(threads, threadId);
    if (remaining === null) {
      dispatch({ type: "cleared" });
      clearThread();
      return;
    }

    await openThread(remaining);
  }, [clearThread, openThread, reloadThreads, state.selectedId]);

  const removeArchived = useCallback(
    async (threadId: string) => {
      const answer = await removeThread(threadId);
      if ("error" in answer) {
        dispatch({ type: "notice", message: answer.error });
        return;
      }

      await reloadThreads();
      dispatch({ type: "notice", message: null });
    },
    [reloadThreads],
  );

  const clearAlerts = useCallback(() => {
    dispatch({ type: "notice", message: null });
    dispatch({ type: "opened" });
  }, []);

  const selected = state.threads.find((thread) => thread.id === state.selectedId) ?? null;

  return {
    ...state,
    selected,
    openThread,
    load,
    reloadThreads,
    startNewChat,
    createThread,
    saveRename,
    setArchived,
    removeSelected,
    removeArchived,
    toggleHistory: () => dispatch({ type: "history-toggled" }),
    startRename: () => dispatch({ type: "rename-started", title: selected?.title ?? "" }),
    cancelRename: () => dispatch({ type: "rename-cancelled" }),
    setTitleDraft: (title: string) => dispatch({ type: "title-drafted", title }),
    askDelete: () => dispatch({ type: "delete-asked" }),
    cancelDelete: () => dispatch({ type: "delete-cancelled" }),
    clearAlerts,
  };
}
