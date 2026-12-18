"use client";

import { useChat } from "@ai-sdk/react";
import { CHANGE_KEYS } from "@v2/contracts";
import type { AgentApprovalView, AgentThread, ApprovalDecision } from "@v2/contracts";
import { DefaultChatTransport } from "ai";
import type { UIMessage } from "ai";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";

import { canvasHandoversOf } from "./canvas-handover";
import type { CanvasHandover } from "./canvas-handover";
import { turnBodyFor } from "./chat-context";
import type { ChatSurfaceContext } from "./chat-context";
import { firstQueueItem } from "./chat-queue";
import { chatRunReducer, initialChatRunState } from "./chat-run-state";
import { useChatThreads } from "./useChatThreads";

import { setReadAloudAction } from "@/app/(app)/preferences-actions";
import {
  AGENT_TURNS_URL,
  addQueuePrompt,
  answerApproval,
  branchThread,
  editQueuePrompt,
  fetchQueue,
  pauseQueuePrompts,
  removeQueuePrompt,
  reorderQueuePrompts,
  resumeQueuePrompts,
  sendQueuePromptNow,
  stopAgentRun,
} from "@/src/ui/agent/chat-client";
import type { ChatQueueItem } from "@/src/ui/agent/chat-client";
import { createdWorkspacesOf, workspacesToEnter } from "@/src/ui/agent/createdWorkspace";
import type { CreatedWorkspace } from "@/src/ui/agent/createdWorkspace";
import { useChangesDispatch, useDataChanges } from "@/src/ui/changes/ChangesProvider";

function textOf(message: UIMessage): string {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");
}

type PendingSend = { text: string; context: ChatSurfaceContext | null };

function useChatSessionValue({
  organizationId,
  initialReadAloud,
  initialReadAloudVoice,
}: {
  organizationId: string;
  initialReadAloud: boolean;
  initialReadAloudVoice: string;
}) {
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const activeRunIdRef = useRef<string | null>(null);
  const [queue, setQueue] = useState<{
    threadId: string | null;
    items: ChatQueueItem[];
    paused: boolean;
  }>({ threadId: null, items: [], paused: false });
  const queueRef = useRef(queue);
  const queueThreadRef = useRef<string | null>(null);
  const surfaceContextRef = useRef<ChatSurfaceContext | null>(null);
  const applyQueue = useCallback(
    (threadId: string, next: { paused: boolean; items: ChatQueueItem[] }) => {
      if (queueThreadRef.current !== threadId) return;
      const value = { threadId, ...next };
      queueRef.current = value;
      setQueue(value);
    },
    [],
  );
  useEffect(() => {
    activeRunIdRef.current = activeRunId;
  }, [activeRunId]);
  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: AGENT_TURNS_URL,
        fetch: async (input, init) => {
          const response = await globalThis.fetch(input, init);
          const runId = response.headers.get("x-agent-run-id");
          if (runId !== null) setActiveRunId(runId);
          return response;
        },
        prepareSendMessagesRequest: ({ messages, messageId, body }) => {
          setActiveRunId(null);
          const last = messages.at(-1);
          return {
            body: {
              ...body,
              messageId: messageId ?? last?.id ?? "",
              text: last === undefined ? "" : textOf(last),
            },
          };
        },
      }),
    [],
  );

  const reconcileRef = useRef<() => void>(() => {});
  const finishOutcomeRef = useRef<"finished" | "error">("finished");
  const { messages, sendMessage, setMessages, status, stop, error } = useChat({
    transport,
    onFinish: () => {
      finishOutcomeRef.current = "finished";
      reconcileRef.current();
    },
    onError: () => {
      finishOutcomeRef.current = "error";
      reconcileRef.current();
    },
  });

  const [state, dispatch] = useReducer(chatRunReducer, initialChatRunState);
  const { run, approvals, deciding, decisionError, composerNotice, draft, editingMessageId } =
    state;
  const [branching, setBranching] = useState<string | null>(null);
  const [readAloudChoice, setReadAloudChoice] = useState<{
    from: boolean;
    to: boolean;
  } | null>(null);
  const [readAloudError, setReadAloudError] = useState<string | null>(null);
  const readAloud =
    readAloudChoice !== null && readAloudChoice.from === initialReadAloud
      ? readAloudChoice.to
      : initialReadAloud;

  const changeReadAloud = useCallback(
    async (enabled: boolean) => {
      const from = readAloud;
      setReadAloudChoice({ from, to: enabled });
      setReadAloudError(null);

      const result = await setReadAloudAction(enabled);
      if (!result.ok) {
        setReadAloudChoice({ from, to: !enabled });
        setReadAloudError(result.error);
      }
    },
    [readAloud],
  );

  const setDraft = useCallback((text: string) => dispatch({ type: "drafted", text }), []);
  const editMessage = useCallback((message: UIMessage) => {
    dispatch({ type: "edit-started", messageId: message.id, text: textOf(message) });
    dispatch({ type: "notice", message: null });
  }, []);
  const cancelEdit = useCallback(() => dispatch({ type: "edit-cleared" }), []);
  const setComposerNotice = useCallback(
    (message: string | null) => dispatch({ type: "notice", message }),
    [],
  );
  const sendComposerText = useCallback(
    (text: string) => {
      setDraft(text);
      setComposerNotice(null);
    },
    [setComposerNotice, setDraft],
  );
  const pendingSend = useRef<PendingSend | null>(null);
  const streamActive = useRef(false);
  const announceChanges = useChangesDispatch();
  const seenHandovers = useRef(new Set<string>());
  const knownWorkspaces = useRef(new Set<string>());

  const streaming = status === "submitted" || status === "streaming";

  const syncQueue = useCallback(
    async (threadId: string, pauseOnOpen: boolean) => {
      const answer = await fetchQueue(threadId);
      if ("error" in answer) return null;

      let paused = answer.paused;
      if (pauseOnOpen && answer.items.length > 0 && !paused) {
        const result = await pauseQueuePrompts(threadId);
        if (!("error" in result)) paused = true;
      }

      if (queueThreadRef.current !== threadId) return null;
      applyQueue(threadId, { paused, items: answer.items });
      return { paused, items: answer.items };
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

  const endStream = useCallback(async () => {
    if (!streamActive.current) return;
    streamActive.current = false;
    const runId = activeRunIdRef.current;
    activeRunIdRef.current = null;
    setActiveRunId(null);
    await Promise.all([stop(), runId === null ? Promise.resolve() : stopAgentRun(runId)]);
  }, [stop]);

  const showThread = useCallback(
    (thread: AgentThread, threadId: string) => {
      if (streamActive.current) return;

      if (thread.status === "interrupted") void pauseQueueIfItems(threadId);

      for (const handover of canvasHandoversOf(thread.messages)) {
        seenHandovers.current.add(handover.id);
      }
      for (const created of createdWorkspacesOf(thread.messages)) {
        knownWorkspaces.current.add(created.id);
      }

      setMessages(thread.messages);
      dispatch({
        type: "thread-shown",
        run: { runId: thread.runId, status: thread.status, abortReason: thread.abortReason },
        approvals: thread.approvals,
      });
    },
    [pauseQueueIfItems, setMessages],
  );

  const clearThread = useCallback(() => {
    setMessages([]);
    dispatch({ type: "thread-cleared" });
    queueThreadRef.current = null;
    queueRef.current = { threadId: null, items: [], paused: false };
    setQueue({ threadId: null, items: [], paused: false });
  }, [setMessages]);

  const { selectedId, createThread, clearAlerts, load, openThread, reloadThreads, ...threads } =
    useChatThreads({ organizationId, showThread, clearThread, endStream });

  useEffect(() => {
    queueThreadRef.current = selectedId;
    if (selectedId === null) return;

    void syncQueue(selectedId, true);
  }, [selectedId, syncQueue]);

  const freshHandovers = useCallback((loaded: readonly UIMessage[]): CanvasHandover[] => {
    const fresh = canvasHandoversOf(loaded).filter(
      (handover) => !seenHandovers.current.has(handover.id),
    );

    for (const handover of fresh) seenHandovers.current.add(handover.id);

    return fresh;
  }, []);

  const freshWorkspaces = useCallback((loaded: readonly UIMessage[]): CreatedWorkspace[] => {
    const fresh = workspacesToEnter(loaded, knownWorkspaces.current);

    for (const created of fresh) knownWorkspaces.current.add(created.id);

    return fresh;
  }, []);

  const sendText = useCallback(
    async (text: string, threadId: string, context: ChatSurfaceContext | null) => {
      streamActive.current = true;

      await sendMessage({ text }, { body: turnBodyFor(threadId, context) });
    },
    [sendMessage],
  );

  const currentQueueFor = useCallback((threadId: string) => {
    return queueRef.current.threadId === threadId
      ? queueRef.current
      : { threadId, items: [] as ChatQueueItem[], paused: false };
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
    [applyQueue, clearAlerts, currentQueueFor, sendText, setComposerNotice],
  );

  const send = useCallback(
    async (
      submission: { text: string; files: readonly File[] },
      context: ChatSurfaceContext | null,
    ): Promise<void> => {
      if (submission.files.length > 0) {
        setComposerNotice("Attachments are not supported yet. Send the text on its own.");
        return;
      }

      if (streaming) {
        const text = submission.text.trim();
        if (text.length === 0 || selectedId === null) return;

        surfaceContextRef.current = context;
        const queued = await addQueuedPrompt(text);
        if (!queued) return;

        sendComposerText("");
        clearAlerts();
        return;
      }

      if (submission.text.length === 0) return;

      surfaceContextRef.current = context;

      if (selectedId === null) {
        const created = await createThread(context?.workspaceId);
        if (!created) return;

        sendComposerText("");
        clearAlerts();
        pendingSend.current = { text: submission.text, context };
        return;
      }

      sendComposerText("");
      clearAlerts();
      streamActive.current = true;
      await sendMessage(
        { text: submission.text },
        {
          body: {
            ...turnBodyFor(selectedId, context),
            ...(editingMessageId === null ? {} : { editMessageId: editingMessageId }),
          },
        },
      );
      dispatch({ type: "edit-cleared" });
    },
    [
      addQueuedPrompt,
      clearAlerts,
      createThread,
      editingMessageId,
      selectedId,
      sendComposerText,
      sendMessage,
      setComposerNotice,
      streaming,
    ],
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
      const next = firstQueueItem(fresh.items, selectedId);
      if (next !== null) await sendQueuedItem(next, selectedId);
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

  const retryReply = useCallback(
    async (reply: UIMessage, context: ChatSurfaceContext | null): Promise<void> => {
      if (selectedId === null || streaming) return;

      const index = messages.findIndex((message) => message.id === reply.id);
      const prompt = [...messages.slice(0, index)]
        .reverse()
        .find((message) => message.role === "user");
      if (prompt === undefined) {
        dispatch({ type: "notice", message: "There is no prompt to retry." });
        return;
      }

      surfaceContextRef.current = context;
      clearAlerts();
      streamActive.current = true;
      await sendMessage(
        { text: textOf(prompt) },
        {
          body: {
            ...turnBodyFor(selectedId, context),
            editMessageId: prompt.id,
            retry: true,
          },
        },
      );
    },
    [clearAlerts, messages, selectedId, sendMessage, streaming],
  );

  const branchFrom = useCallback(
    async (message: UIMessage, context: ChatSurfaceContext | null): Promise<void> => {
      if (selectedId === null || streaming || branching !== null) return;

      setBranching(message.id);
      try {
        const answer = await branchThread({
          threadId: selectedId,
          messageId: message.id,
          workspaceId: context?.workspaceId,
        });

        if ("error" in answer) {
          dispatch({ type: "notice", message: answer.error });
          return;
        }

        await reloadThreads();
        await openThread(answer.thread.id);

        if (message.role === "user") {
          dispatch({ type: "drafted", text: textOf(message) });
        }
      } finally {
        setBranching(null);
      }
    },
    [branching, openThread, reloadThreads, selectedId, streaming],
  );

  useEffect(() => {
    const pending = pendingSend.current;
    if (pending === null || selectedId === null) return;

    pendingSend.current = null;
    void sendText(pending.text, selectedId, pending.context);
  }, [selectedId, sendText]);

  const reconcile = useCallback(() => {
    if (!streamActive.current) return;
    streamActive.current = false;
    const outcome = finishOutcomeRef.current;
    activeRunIdRef.current = null;
    setActiveRunId(null);
    announceChanges([CHANGE_KEYS.credits]);

    void (async () => {
      await load();
      await reloadThreads();

      const threadId = selectedId;
      if (threadId === null || queueThreadRef.current !== threadId) return;

      if (outcome === "error") {
        await pauseQueueIfItems(threadId);
        return;
      }

      const answer = await fetchQueue(threadId);
      if ("error" in answer) return;
      applyQueue(threadId, { paused: answer.paused, items: answer.items });
      if (answer.paused) return;

      const next = firstQueueItem(answer.items, threadId);
      if (next !== null) await sendQueuedItem(next, threadId);
    })();
  }, [
    announceChanges,
    applyQueue,
    load,
    pauseQueueIfItems,
    reloadThreads,
    selectedId,
    sendQueuedItem,
  ]);

  useEffect(() => {
    reconcileRef.current = reconcile;
  }, [reconcile]);

  useEffect(
    () => () => {
      const runId = activeRunIdRef.current;
      if (runId === null) return;
      activeRunIdRef.current = null;
      void stopAgentRun(runId);
    },
    [],
  );

  useDataChanges(
    [CHANGE_KEYS.threads],
    useCallback(() => {
      void reloadThreads();
    }, [reloadThreads]),
  );

  useDataChanges(
    [CHANGE_KEYS.queue],
    useCallback(() => {
      const threadId = queueThreadRef.current;
      if (threadId === null) return;
      void syncQueue(threadId, false);
    }, [syncQueue]),
  );

  async function decide(approval: AgentApprovalView, decision: ApprovalDecision): Promise<void> {
    if (deciding !== null) return;

    dispatch({ type: "deciding", toolCallId: approval.toolCallId });

    try {
      const answer = await answerApproval(approval, decision);

      if ("error" in answer) {
        dispatch({ type: "decision-failed", message: answer.error });
        return;
      }

      await load();
    } finally {
      dispatch({ type: "deciding", toolCallId: null });
    }
  }

  async function stopRun(): Promise<void> {
    const runId = activeRunIdRef.current ?? run.runId;
    if (runId !== null) await stopAgentRun(runId);

    activeRunIdRef.current = null;
    setActiveRunId(null);
    await stop();
    if (selectedId !== null) await pauseQueueIfItems(selectedId);
    await load();
  }

  return {
    ...threads,
    selectedId,
    openThread,
    editingMessageId,
    branching,
    editMessage,
    cancelEdit,
    retryReply,
    branchFrom,
    messages,
    status,
    streaming,
    error,
    stop,
    run,
    approvals,
    deciding,
    decisionError,
    composerNotice,
    draft,
    setDraft,
    send,
    decide,
    stopRun,
    queueItems: queue.threadId === selectedId ? queue.items : [],
    queuePaused: queue.threadId === selectedId ? queue.paused : false,
    editQueuedPrompt,
    removeQueuedPrompt,
    reorderQueuedPrompts,
    resumeQueue,
    sendQueuedNow,
    freshHandovers,
    freshWorkspaces,
    readAloud,
    readAloudVoice: initialReadAloudVoice,
    readAloudError,
    changeReadAloud,
  };
}

export type ChatSession = ReturnType<typeof useChatSessionValue>;

const ChatSessionContext = createContext<ChatSession | null>(null);

export function ChatSessionProvider({
  organizationId,
  initialReadAloud = false,
  initialReadAloudVoice = "",
  children,
}: {
  organizationId: string;
  initialReadAloud?: boolean;
  initialReadAloudVoice?: string;
  children: ReactNode;
}) {
  const session = useChatSessionValue({ organizationId, initialReadAloud, initialReadAloudVoice });

  return <ChatSessionContext.Provider value={session}>{children}</ChatSessionContext.Provider>;
}

export function useChatSession(): ChatSession {
  const session = useContext(ChatSessionContext);
  if (session === null) throw new Error("The chat panel must sit inside ChatSessionProvider");

  return session;
}
