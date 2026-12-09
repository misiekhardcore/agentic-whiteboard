"use client";

import { useChat } from "@ai-sdk/react";
import { ChatError } from "@konopskidev/ui/components/ai/chat-error";
import { MessageActions } from "@konopskidev/ui/components/ai/message-actions";
import type { MessageActionsProps } from "@konopskidev/ui/components/ai/message-actions";
import { PromptInput } from "@konopskidev/ui/components/ai/prompt-input";
import { Reasoning } from "@konopskidev/ui/components/ai/reasoning";
import { Response } from "@konopskidev/ui/components/ai/response";
import { Tool } from "@konopskidev/ui/components/ai/tool";
import type { ToolPart } from "@konopskidev/ui/components/ai/tool";
import { TypingIndicator } from "@konopskidev/ui/components/ai/typing-indicator";
import { Bubble, BubbleContent } from "@konopskidev/ui/components/bubble";
import { Button } from "@konopskidev/ui/components/button";
import { Card } from "@konopskidev/ui/components/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@konopskidev/ui/components/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@konopskidev/ui/components/empty";
import { Input } from "@konopskidev/ui/components/input";
import {
  Message,
  MessageContent,
  MessageFooter,
  MessageGroup,
} from "@konopskidev/ui/components/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@konopskidev/ui/components/message-scroller";
import { Spinner } from "@konopskidev/ui/components/spinner";
import { CHAT_TITLE_MAX } from "@v2/contracts";
import type {
  AgentApprovalView,
  AgentThread,
  ApprovalDecision,
  ChatThreadSummary,
} from "@v2/contracts";
import { DefaultChatTransport } from "ai";
import type { UIMessage } from "ai";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { actionTextOf, answerShowsContent } from "./agent-transcript";
import { ApprovalCard } from "./ApprovalCard";
import { canvasHandoversOf } from "./canvas-handover";
import { useOptionalCanvasActions } from "./CanvasActions";
import { activeThreads, archivedThreads, contextLabel, nextThreadId } from "./thread-list";

import { routes } from "@/src/routes";
import { createdWorkspacesOf, workspacesToEnter } from "@/src/ui/agent/createdWorkspace";

function textOf(message: UIMessage): string {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");
}

type RunState = Pick<AgentThread, "runId" | "status" | "abortReason">;

const NO_RUN: RunState = { runId: null, status: "idle", abortReason: null };

const THREAD_URL = "/api/agent/thread";

const THREADS_URL = "/api/agent/threads";

const TURNS_URL = "/api/agent/turns";

async function errorFrom(response: Response, fallback: string): Promise<string> {
  const body = (await response.json().catch(() => ({}))) as { error?: unknown };
  return typeof body.error === "string" ? body.error : fallback;
}

async function fetchThread(threadId: string): Promise<AgentThread | { error: string }> {
  try {
    const response = await fetch(`${THREAD_URL}?threadId=${encodeURIComponent(threadId)}`, {
      cache: "no-store",
    });

    if (!response.ok) {
      return { error: await errorFrom(response, "The conversation could not be read.") };
    }

    const thread = (await response.json()) as AgentThread;

    return { ...thread, approvals: thread.approvals ?? [] };
  } catch {
    return { error: "The conversation could not be read." };
  }
}

type ThreadsAnswer = { threads: ChatThreadSummary[] } | { error: string };

async function fetchThreads(): Promise<ThreadsAnswer> {
  try {
    const response = await fetch(`${THREADS_URL}?archived=1`, { cache: "no-store" });

    if (!response.ok) {
      return { error: await errorFrom(response, "Your chats could not be read.") };
    }

    const body = (await response.json()) as { threads?: unknown };
    if (!Array.isArray(body.threads)) return { error: "Your chats could not be read." };

    return { threads: body.threads as ChatThreadSummary[] };
  } catch {
    return { error: "Your chats could not be read." };
  }
}

type ThreadAnswer = { thread: ChatThreadSummary } | { error: string };

async function newThread(workspaceId?: string): Promise<ThreadAnswer> {
  try {
    const response = await fetch(THREADS_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(workspaceId === undefined ? {} : { workspaceId }),
      cache: "no-store",
    });

    if (!response.ok) {
      return { error: await errorFrom(response, "A new chat could not be started.") };
    }

    return (await response.json()) as ThreadAnswer;
  } catch {
    return { error: "A new chat could not be started." };
  }
}

async function changeThread(id: string, action: "archive" | "restore"): Promise<ThreadAnswer> {
  try {
    const response = await fetch(`${THREADS_URL}/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action }),
      cache: "no-store",
    });

    if (!response.ok) {
      return { error: await errorFrom(response, "The chat could not be changed.") };
    }

    return (await response.json()) as ThreadAnswer;
  } catch {
    return { error: "The chat could not be changed." };
  }
}

async function renameThread(id: string, title: string): Promise<ThreadAnswer> {
  try {
    const response = await fetch(`${THREADS_URL}/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "rename", title }),
      cache: "no-store",
    });

    if (!response.ok) {
      return { error: await errorFrom(response, "The chat could not be renamed.") };
    }

    return (await response.json()) as ThreadAnswer;
  } catch {
    return { error: "The chat could not be renamed." };
  }
}

async function removeThread(id: string): Promise<{ deleted: true } | { error: string }> {
  try {
    const response = await fetch(`${THREADS_URL}/${encodeURIComponent(id)}`, {
      method: "DELETE",
      cache: "no-store",
    });

    if (!response.ok) {
      return { error: await errorFrom(response, "The chat could not be deleted.") };
    }

    return (await response.json()) as { deleted: true };
  } catch {
    return { error: "The chat could not be deleted." };
  }
}

function statusLine(state: RunState, streaming: boolean): string {
  if (streaming && state.status !== "aborted") return "Working…";

  switch (state.status) {
    case "running":
      return "Working…";
    case "awaiting_approval":
      return "Waiting for your approval.";
    case "idle":
      return "Idle";
    case "interrupted":
      return "Interrupted — the process stopped. Your next message resumes from the checkpoint.";
    case "stopped":
      return "Stopped by you.";
    case "failed":
      return "Failed — the model did not answer.";
    case "aborted":
      if (state.abortReason === "membership-removed") {
        return "Stopped: you no longer have access to this workspace.";
      }
      return state.abortReason === null
        ? "Stopped: authority was lost."
        : `Stopped: ${state.abortReason}.`;
  }
}

function isToolPart(part: UIMessage["parts"][number]): part is ToolPart {
  return part.type === "dynamic-tool" || part.type.startsWith("tool-");
}

async function copyMessage(value: string): Promise<void> {
  await navigator.clipboard.writeText(value);
}

const copyAction = copyMessage as unknown as MessageActionsProps["onCopy"];

function readAloud(value: string): void {
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(new SpeechSynthesisUtterance(value));
}

function MessageView({ message }: { message: UIMessage }) {
  const mine = message.role === "user";
  const actionText = actionTextOf(message);

  return (
    <Message align={mine ? "end" : "start"}>
      <MessageContent>
        <MessageGroup>
          {message.parts.map((part, index) => {
            if (part.type === "text") {
              return mine ? (
                <Bubble key={index}>
                  <BubbleContent>{part.text}</BubbleContent>
                </Bubble>
              ) : (
                <Response key={index} part={part} />
              );
            }

            if (part.type === "reasoning") {
              return <Reasoning key={index} part={part} />;
            }

            if (isToolPart(part)) {
              return <Tool key={index} part={part} />;
            }

            return null;
          })}
        </MessageGroup>

        {actionText.length === 0 ? null : (
          <MessageFooter>
            <MessageActions
              copyValue={actionText}
              onCopy={copyAction}
              onReadAloud={mine ? undefined : () => readAloud(actionText)}
            />
          </MessageFooter>
        )}
      </MessageContent>
    </Message>
  );
}

function lastActivityLabel(iso: string): string {
  return iso.slice(0, 10);
}

export function AgentPanel({ workspaceId }: { workspaceId?: string }) {
  const [threads, setThreads] = useState<ChatThreadSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [threadNotice, setThreadNotice] = useState<string | null>(null);
  const [threadsError, setThreadsError] = useState<string | null>(null);

  const selected = threads.find((thread) => thread.id === selectedId) ?? null;

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: TURNS_URL,
        prepareSendMessagesRequest: ({ messages, messageId }) => {
          const last = messages.at(-1);
          return {
            body: {
              ...(workspaceId === undefined ? {} : { workspaceId }),
              threadId: selectedId ?? "",
              messageId: messageId ?? last?.id ?? "",
              text: last === undefined ? "" : textOf(last),
            },
          };
        },
      }),
    [selectedId, workspaceId],
  );

  const { messages, sendMessage, setMessages, status, stop, error } = useChat({
    transport,
  });

  const [run, setRun] = useState<RunState>(NO_RUN);
  const [loading, setLoading] = useState(true);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [composerNotice, setComposerNotice] = useState<string | null>(null);
  const [approvals, setApprovals] = useState<AgentApprovalView[]>([]);
  const [deciding, setDeciding] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const pendingSend = useRef<string | null>(null);
  const sent = useRef(false);
  const router = useRouter();
  const canvasActions = useOptionalCanvasActions();
  const publish = canvasActions?.publish;
  const published = useRef(new Set<string>());
  const navigated = useRef(new Set<string>());
  const known = useRef(new Set<string>());

  const streaming = status === "submitted" || status === "streaming";

  const remember = useCallback((loaded: readonly UIMessage[]) => {
    for (const handover of canvasHandoversOf(loaded)) published.current.add(handover.id);
    for (const created of createdWorkspacesOf(loaded)) known.current.add(created.id);
  }, []);

  useEffect(() => {
    if (publish === undefined) return;

    for (const handover of canvasHandoversOf(messages)) {
      if (published.current.has(handover.id)) continue;

      published.current.add(handover.id);
      publish(handover);
    }
  }, [messages, publish]);

  useEffect(() => {
    if (workspaceId !== undefined) return;

    for (const created of workspacesToEnter(messages, known.current)) {
      if (navigated.current.has(created.id)) continue;

      navigated.current.add(created.id);
      router.push(routes.workspace(created.id));
    }
  }, [messages, router, workspaceId]);

  const showThread = useCallback(
    (thread: AgentThread) => {
      remember(thread.messages);
      setMessages(thread.messages);
      setApprovals(thread.approvals);
      setRun({ runId: thread.runId, status: thread.status, abortReason: thread.abortReason });
      setThreadError(null);
      setLoading(false);
    },
    [remember, setMessages],
  );

  const openThread = useCallback(
    async (threadId: string) => {
      setSelectedId(threadId);
      setRun(NO_RUN);
      setApprovals([]);
      setThreadError(null);
      setConfirmDelete(false);
      setRenaming(false);
      setLoading(true);

      const thread = await fetchThread(threadId);
      if ("error" in thread) {
        setThreadError(thread.error);
        setLoading(false);
        return;
      }

      showThread(thread);
    },
    [showThread],
  );

  const reloadThreads = useCallback(async (): Promise<ChatThreadSummary[]> => {
    const answer = await fetchThreads();

    if ("error" in answer) {
      setThreadsError(answer.error);
      return [];
    }

    setThreads(answer.threads);
    setThreadsError(null);
    return answer.threads;
  }, []);

  useEffect(() => {
    let active = true;

    void fetchThreads().then((answer) => {
      if (!active) return;

      if ("error" in answer) {
        setThreadsError(answer.error);
        setLoading(false);
        return;
      }

      setThreads(answer.threads);
      const first = activeThreads(answer.threads)[0];

      if (first !== undefined) {
        void openThread(first.id);
        return;
      }

      void newThread(workspaceId).then((created) => {
        if (!active) return;

        if ("error" in created) {
          setThreadNotice(created.error);
          setLoading(false);
          return;
        }

        setThreads([created.thread]);
        setSelectedId(created.thread.id);
        setLoading(false);
      });
    });

    return () => {
      active = false;
    };
  }, [openThread, workspaceId]);

  useEffect(() => {
    const text = pendingSend.current;
    if (text === null || selectedId === null) return;

    pendingSend.current = null;
    sent.current = true;
    void sendMessage({ text });
  }, [selectedId, sendMessage]);

  const load = useCallback(async () => {
    const threadId = selectedId;
    if (threadId === null) return;

    const thread = await fetchThread(threadId);
    if ("error" in thread) {
      setThreadError(thread.error);
      setLoading(false);
      return;
    }

    showThread(thread);
  }, [selectedId, showThread]);

  useEffect(() => {
    if (!sent.current || streaming) return;
    sent.current = false;

    void (async () => {
      await load();
      await reloadThreads();
    })();
  }, [load, reloadThreads, streaming]);

  async function startNewChat(): Promise<void> {
    setThreadNotice(null);
    const answer = await newThread(workspaceId);

    if ("error" in answer) {
      setThreadNotice(answer.error);
      return;
    }

    setThreads((current) => [answer.thread, ...current]);
    setSelectedId(answer.thread.id);
    setMessages([]);
    setApprovals([]);
    setRun(NO_RUN);
    setThreadError(null);
    setRenaming(false);
    setConfirmDelete(false);
    setLoading(false);
  }

  async function saveRename(): Promise<void> {
    const threadId = selectedId;
    const title = titleDraft.trim();
    if (threadId === null || title.length === 0) return;

    const answer = await renameThread(threadId, title);
    if ("error" in answer) {
      setThreadNotice(answer.error);
      return;
    }

    setThreads((current) =>
      current.map((thread) => (thread.id === threadId ? answer.thread : thread)),
    );
    setRenaming(false);
    setThreadNotice(null);
  }

  async function setArchived(threadId: string, archived: boolean): Promise<void> {
    const answer = await changeThread(threadId, archived ? "archive" : "restore");
    if ("error" in answer) {
      setThreadNotice(answer.error);
      return;
    }

    await reloadThreads();
    setThreadNotice(null);

    if (archived && threadId === selectedId) {
      const remaining = nextThreadId(
        threads.map((thread) => (thread.id === threadId ? answer.thread : thread)),
        threadId,
      );

      if (remaining === null) {
        setSelectedId(null);
        setMessages([]);
        setApprovals([]);
        setRun(NO_RUN);
      } else {
        await openThread(remaining);
      }
    }
  }

  async function removeSelected(): Promise<void> {
    const threadId = selectedId;
    if (threadId === null) return;

    const answer = await removeThread(threadId);
    if ("error" in answer) {
      setThreadNotice(answer.error);
      setConfirmDelete(false);
      return;
    }

    const remaining = nextThreadId(threads, threadId);
    await reloadThreads();
    setConfirmDelete(false);

    if (remaining === null) {
      setSelectedId(null);
      setMessages([]);
      setApprovals([]);
      setRun(NO_RUN);
    } else {
      await openThread(remaining);
    }
  }

  async function removeArchived(threadId: string): Promise<void> {
    const answer = await removeThread(threadId);
    if ("error" in answer) {
      setThreadNotice(answer.error);
      return;
    }

    await reloadThreads();
    setThreadNotice(null);
  }

  async function send(submission: { text: string; files: readonly File[] }): Promise<void> {
    if (submission.text.length === 0 || streaming) return;

    if (submission.files.length > 0) {
      setComposerNotice("Attachments are not supported yet. Send the text on its own.");
      return;
    }

    const threadId = selectedId;

    if (threadId === null) {
      const answer = await newThread(workspaceId);

      if ("error" in answer) {
        setThreadNotice(answer.error);
        return;
      }

      setThreads((current) => [answer.thread, ...current]);
      setLoading(false);
      setDraft("");
      setComposerNotice(null);
      setThreadError(null);
      setThreadNotice(null);
      pendingSend.current = submission.text;
      setSelectedId(answer.thread.id);
      return;
    }

    setDraft("");
    setComposerNotice(null);
    setThreadError(null);
    setThreadNotice(null);
    sent.current = true;
    await sendMessage({ text: submission.text });
  }

  async function decide(approval: AgentApprovalView, decision: ApprovalDecision): Promise<void> {
    if (deciding !== null) return;

    setDeciding(approval.toolCallId);
    setDecisionError(null);

    try {
      const response = await fetch("/api/agent/approvals/decision", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...decision,
          runId: approval.runId,
          toolCallId: approval.toolCallId,
        }),
        cache: "no-store",
      });
      const body = (await response.json().catch(() => ({}))) as { error?: unknown };

      if (!response.ok) {
        setDecisionError(
          typeof body.error === "string" ? body.error : "The approval could not be answered.",
        );
        return;
      }

      await load();
    } catch {
      setDecisionError("The approval could not reach the server.");
    } finally {
      setDeciding(null);
    }
  }

  async function stopRun(): Promise<void> {
    if (run.runId !== null) {
      await fetch(`/api/agent/runs/${encodeURIComponent(run.runId)}/stop`, {
        method: "POST",
      }).catch(() => undefined);
    }

    await stop();
    await load();
  }

  const current = activeThreads(threads);
  const archived = archivedThreads(threads);

  return (
    <Card className="flex h-full flex-col overflow-hidden p-0">
      <header className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium" data-testid="thread-title">
            {selected?.title ?? "New chat"}
          </p>
          <p className="text-xs text-muted-foreground">{statusLine(run, streaming)}</p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button variant="outline" size="xs" onClick={() => void startNewChat()}>
            New chat
          </Button>

          {selected === null ? null : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="xs" aria-label="Chat menu">
                  ⋯
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onSelect={() => {
                    setRenaming(true);
                    setTitleDraft(selected.title);
                    setConfirmDelete(false);
                  }}
                >
                  Rename
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void setArchived(selected.id, true)}>
                  Archive
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => {
                    setConfirmDelete(true);
                    setRenaming(false);
                  }}
                >
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </header>

      {renaming && selected !== null ? (
        <form
          className="flex items-center gap-2 border-b border-border px-4 py-2"
          onSubmit={(event) => {
            event.preventDefault();
            void saveRename();
          }}
        >
          <Input
            value={titleDraft}
            onChange={(event) => setTitleDraft(event.target.value)}
            aria-label="Chat title"
            maxLength={CHAT_TITLE_MAX}
            autoFocus
            className="h-8"
          />
          <Button type="submit" size="xs">
            Save
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={() => setRenaming(false)}>
            Cancel
          </Button>
        </form>
      ) : null}

      {confirmDelete && selected !== null ? (
        <div className="flex flex-col gap-2 border-b border-border px-4 py-2 text-sm">
          <p>
            Delete <span className="font-medium">“{selected.title}”</span>? This removes its
            transcript too.
          </p>
          <div className="flex gap-2">
            <Button variant="destructive" size="xs" onClick={() => void removeSelected()}>
              Delete
            </Button>
            <Button variant="ghost" size="xs" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      <div className="border-b border-border px-4 py-2">
        <button
          type="button"
          className="flex w-full items-center justify-between text-xs font-medium text-muted-foreground"
          onClick={() => setHistoryOpen((open) => !open)}
          aria-expanded={historyOpen}
        >
          <span>History</span>
          <span aria-hidden="true">{historyOpen ? "−" : "+"}</span>
        </button>

        {!historyOpen ? null : (
          <div
            className="mt-2 flex max-h-56 flex-col gap-2 overflow-y-auto"
            data-testid="chat-history"
          >
            {threadsError === null ? null : (
              <p className="text-xs text-destructive">{threadsError}</p>
            )}

            {current.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No chats yet. Send a message to start one.
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {current.map((thread) => (
                  <li key={thread.id}>
                    <button
                      type="button"
                      onClick={() => void openThread(thread.id)}
                      aria-current={thread.id === selectedId ? "true" : undefined}
                      className={
                        thread.id === selectedId
                          ? "flex w-full flex-col rounded px-2 py-1 text-left text-sm outline-none ring-1 ring-border"
                          : "flex w-full flex-col rounded px-2 py-1 text-left text-sm outline-none hover:bg-accent"
                      }
                    >
                      <span className="truncate">{thread.title}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        {contextLabel(thread.context)} · {lastActivityLabel(thread.lastActivityAt)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {archived.length === 0 ? null : (
              <div className="flex flex-col gap-1 border-t border-border pt-2">
                <p className="text-xs font-medium text-muted-foreground">Archived</p>
                {archived.map((thread) => (
                  <div
                    key={thread.id}
                    className="flex items-center justify-between gap-2 rounded px-2 py-1 text-sm"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{thread.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {contextLabel(thread.context)}
                      </span>
                    </span>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => void setArchived(thread.id, false)}
                    >
                      Restore
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => void removeArchived(thread.id)}
                    >
                      Delete
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {threadNotice === null ? null : <ChatError error={threadNotice} />}

      <MessageScrollerProvider autoScroll>
        <div className="min-h-0 flex-1">
          <MessageScroller>
            <MessageScrollerViewport aria-label="Conversation">
              <MessageScrollerContent className="gap-4 px-4 py-4">
                {loading ? (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Spinner />
                    Loading the conversation…
                  </p>
                ) : null}

                {!loading && messages.length === 0 ? (
                  <Empty>
                    <EmptyHeader>
                      <EmptyTitle>Nothing asked yet</EmptyTitle>
                      <EmptyDescription>
                        Ask the agent to read a document or change something on the canvas.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : null}

                {messages.map((message) => (
                  <MessageScrollerItem key={message.id} messageId={message.id}>
                    <MessageView message={message} />
                  </MessageScrollerItem>
                ))}

                {approvals.map((approval) => (
                  <MessageScrollerItem
                    key={approval.toolCallId}
                    messageId={`approval-${approval.toolCallId}`}
                  >
                    <ApprovalCard
                      approval={approval}
                      onDecide={(decision) => void decide(approval, decision)}
                    />
                  </MessageScrollerItem>
                ))}

                {decisionError === null ? null : <ChatError error={decisionError} />}

                <TypingIndicator status={status} hasContent={answerShowsContent(messages)} />

                {composerNotice === null ? null : <ChatError error={composerNotice} />}

                {threadError === null ? null : (
                  <ChatError error={threadError} onRetry={() => void load()} />
                )}

                {error === undefined ? null : <ChatError error={error} />}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
        </div>
      </MessageScrollerProvider>

      <div className="border-t border-border p-3">
        <PromptInput
          value={draft}
          onValueChange={setDraft}
          onSubmit={(submission) => void send(submission)}
          onStop={() => void stopRun()}
          status={status}
          labels={{
            message: "Message the agent",
            send: "Send",
            stop: "Stop the run",
          }}
        />
      </div>
    </Card>
  );
}
