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
} from "react";
import type { ReactNode } from "react";

import { canvasHandoversOf } from "./canvas-handover";
import type { CanvasHandover } from "./canvas-handover";
import { turnBodyFor } from "./chat-context";
import type { ChatSurfaceContext } from "./chat-context";
import { chatRunReducer, initialChatRunState } from "./chat-run-state";
import { useChatThreads } from "./useChatThreads";

import { AGENT_TURNS_URL, answerApproval, stopAgentRun } from "@/src/ui/agent/chat-client";
import { createdWorkspacesOf, workspacesToEnter } from "@/src/ui/agent/createdWorkspace";
import type { CreatedWorkspace } from "@/src/ui/agent/createdWorkspace";
import { useDataChanges } from "@/src/ui/changes/ChangesProvider";

function textOf(message: UIMessage): string {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");
}

type PendingSend = { text: string; context: ChatSurfaceContext | null };

function useChatSessionValue() {
  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: AGENT_TURNS_URL,
        prepareSendMessagesRequest: ({ messages, messageId, body }) => {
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

  const { messages, sendMessage, setMessages, status, stop, error } = useChat({ transport });

  const [state, dispatch] = useReducer(chatRunReducer, initialChatRunState);
  const { run, approvals, deciding, decisionError, composerNotice, draft } = state;

  const setDraft = useCallback((text: string) => dispatch({ type: "drafted", text }), []);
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
  const sent = useRef(false);
  const seenHandovers = useRef(new Set<string>());
  const knownWorkspaces = useRef(new Set<string>());

  const streaming = status === "submitted" || status === "streaming";

  const showThread = useCallback(
    (thread: AgentThread) => {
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
    [setMessages],
  );

  const clearThread = useCallback(() => {
    setMessages([]);
    dispatch({ type: "thread-cleared" });
  }, [setMessages]);

  const { selectedId, createThread, clearAlerts, load, reloadThreads, ...threads } = useChatThreads(
    { showThread, clearThread },
  );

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
      sent.current = true;

      await sendMessage({ text }, { body: turnBodyFor(threadId, context) });
    },
    [sendMessage],
  );

  const send = useCallback(
    async (
      submission: { text: string; files: readonly File[] },
      context: ChatSurfaceContext | null,
    ): Promise<void> => {
      if (submission.text.length === 0 || streaming) return;

      if (submission.files.length > 0) {
        setComposerNotice("Attachments are not supported yet. Send the text on its own.");
        return;
      }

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
      await sendText(submission.text, selectedId, context);
    },
    [clearAlerts, createThread, selectedId, sendComposerText, sendText, streaming],
  );

  useEffect(() => {
    const pending = pendingSend.current;
    if (pending === null || selectedId === null) return;

    pendingSend.current = null;
    void sendText(pending.text, selectedId, pending.context);
  }, [selectedId, sendText]);

  useEffect(() => {
    if (!sent.current || streaming) return;
    sent.current = false;

    void (async () => {
      await load();
      await reloadThreads();
    })();
  }, [load, reloadThreads, streaming]);

  useDataChanges(
    [CHANGE_KEYS.threads],
    useCallback(() => {
      void reloadThreads();
    }, [reloadThreads]),
  );

  async function decide(approval: AgentApprovalView, decision: ApprovalDecision): Promise<void> {
    if (deciding !== null) return;

    dispatch({ type: "deciding", toolCallId: approval.toolCallId });
    dispatch({ type: "decision-failed", message: "" });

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
    if (run.runId !== null) await stopAgentRun(run.runId);

    await stop();
    await load();
  }

  return {
    ...threads,
    selectedId,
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
    freshHandovers,
    freshWorkspaces,
  };
}

export type ChatSession = ReturnType<typeof useChatSessionValue>;

const ChatSessionContext = createContext<ChatSession | null>(null);

export function ChatSessionProvider({ children }: { children: ReactNode }) {
  const session = useChatSessionValue();

  return <ChatSessionContext.Provider value={session}>{children}</ChatSessionContext.Provider>;
}

export function useChatSession(): ChatSession {
  const session = useContext(ChatSessionContext);
  if (session === null) throw new Error("The chat panel must sit inside ChatSessionProvider");

  return session;
}
