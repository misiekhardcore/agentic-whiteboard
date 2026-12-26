import { CHANGE_KEYS } from "@v2/contracts";
import type { AgentThread, ChatThreadSummary } from "@v2/contracts";
import { useCallback, useEffect, useReducer, useRef } from "react";

import { readSelectedThread, rememberSelectedThread } from "./chat-selection";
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
import { useLiveData } from "@/src/ui/changes/ChangesProvider";

function browserSelection(organizationId: string): string | null {
  if (typeof window === "undefined") return null;

  return readSelectedThread(window.sessionStorage, organizationId);
}

function rememberSelection(organizationId: string, threadId: string | null): void {
  if (typeof window === "undefined") return;

  rememberSelectedThread(window.sessionStorage, threadId, organizationId);
}

export function useChatThreads({
  organizationId,
  showThread,
  clearThread,
  endStream,
}: {
  organizationId: string;
  showThread: (thread: AgentThread, threadId: string) => void;
  clearThread: () => void;
  endStream: () => Promise<void>;
}) {
  const [state, dispatch] = useReducer(chatThreadsReducer, initialChatThreadsState);
  const choseChat = useRef(false);

  const openThread = useCallback(
    async (threadId: string) => {
      dispatch({ type: "opening", threadId });
      await endStream();

      const thread = await fetchThread(threadId);
      if ("error" in thread) {
        dispatch({ type: "open-failed", message: thread.error });
        return;
      }

      dispatch({ type: "opened" });
      rememberSelection(organizationId, threadId);
      showThread(thread, threadId);
    },
    [organizationId, endStream, showThread],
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

  useLiveData(
    [CHANGE_KEYS.threads],
    async () => {
      await reloadThreads();
      return null;
    },
    [],
    { initial: false },
  );

  useEffect(() => {
    let active = true;
    const remembered = browserSelection(organizationId);

    void fetchThreads().then((answer) => {
      if (!active || choseChat.current) return;

      if ("error" in answer) {
        dispatch({ type: "list-failed", message: answer.error });
        return;
      }

      dispatch({ type: "list-loaded", threads: answer.threads });

      const activeList = activeThreads(answer.threads);
      const reopened = activeList.find((thread) => thread.id === remembered);
      const next = reopened ?? activeList[0];

      if (next === undefined) {
        dispatch({ type: "idle" });
        return;
      }

      void openThread(next.id);
    });

    return () => {
      active = false;
    };
  }, [organizationId, openThread]);

  const load = useCallback(async () => {
    const threadId = state.selectedId;
    if (threadId === null) return;

    const thread = await fetchThread(threadId);
    if ("error" in thread) {
      dispatch({ type: "open-failed", message: thread.error });
      return;
    }

    dispatch({ type: "opened" });
    showThread(thread, threadId);
  }, [showThread, state.selectedId]);

  const createThread = useCallback(
    async (workspaceId?: string): Promise<boolean> => {
      choseChat.current = true;
      await endStream();

      const answer = await newThread(workspaceId);
      if ("error" in answer) {
        dispatch({ type: "notice", message: answer.error });
        return false;
      }

      dispatch({ type: "created", thread: answer.thread });
      rememberSelection(organizationId, answer.thread.id);
      clearThread();
      return true;
    },
    [organizationId, clearThread, endStream],
  );

  const startNewChat = useCallback(
    async (workspaceId?: string) => {
      await createThread(workspaceId);
    },
    [createThread],
  );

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
      if (archived && threadId === state.selectedId) await endStream();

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
        rememberSelection(organizationId, null);
        clearThread();
        return;
      }

      await openThread(remaining);
    },
    [organizationId, clearThread, endStream, openThread, reloadThreads, state.selectedId],
  );

  const removeSelected = useCallback(async () => {
    const threadId = state.selectedId;
    if (threadId === null) return;

    await endStream();

    const answer = await removeThread(threadId);
    if ("error" in answer) {
      dispatch({ type: "notice", message: answer.error });
      dispatch({ type: "confirm-cancelled" });
      return;
    }

    const threads = await reloadThreads();
    dispatch({ type: "confirm-cancelled" });

    const remaining = nextThreadId(threads, threadId);
    if (remaining === null) {
      dispatch({ type: "cleared" });
      rememberSelection(organizationId, null);
      clearThread();
      return;
    }

    await openThread(remaining);
  }, [organizationId, clearThread, endStream, openThread, reloadThreads, state.selectedId]);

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

  const confirmThreadAction = useCallback(async () => {
    const confirmed = state.confirmAction;
    const threadId = state.selectedId;
    if (confirmed === null || threadId === null) return;

    dispatch({ type: "confirm-cancelled" });

    if (confirmed === "archive") {
      await setArchived(threadId, true);
      return;
    }

    await removeSelected();
  }, [removeSelected, setArchived, state.confirmAction, state.selectedId]);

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
    confirmThreadAction,
    openHistory: () => dispatch({ type: "history-opened" }),
    closeHistory: () => dispatch({ type: "history-closed" }),
    startRename: () => dispatch({ type: "rename-started", title: selected?.title ?? "" }),
    cancelRename: () => dispatch({ type: "rename-cancelled" }),
    setTitleDraft: (title: string) => dispatch({ type: "title-drafted", title }),
    askThreadAction: (action: "archive" | "delete") => dispatch({ type: "confirm-asked", action }),
    cancelThreadAction: () => dispatch({ type: "confirm-cancelled" }),
    clearAlerts,
  };
}
