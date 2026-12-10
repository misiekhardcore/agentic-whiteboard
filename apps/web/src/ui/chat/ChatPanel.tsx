"use client";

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
import type { AgentThread, ChatThreadSummary } from "@v2/contracts";
import type { UIMessage } from "ai";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { actionTextOf, answerShowsContent } from "./agent-transcript";
import { ApprovalCard } from "./ApprovalCard";
import { useOptionalCanvasActions } from "./CanvasActions";
import { composerContextSentence, emptyChatSentence, runWorkspaceIdOf } from "./chat-context";
import type { ChatSurfaceContext } from "./chat-context";
import { useChatSession } from "./chat-session";
import { activeThreads, archivedThreads, contextLabel } from "./thread-list";

import { routes } from "@/src/routes";

function statusLine(
  state: Pick<AgentThread, "status" | "abortReason">,
  streaming: boolean,
): string {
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

export function ChatContextLine({ context }: { context: ChatSurfaceContext | null }) {
  return (
    <p data-testid="chat-context" className="text-xs text-muted-foreground">
      {composerContextSentence(context)}
    </p>
  );
}

export function ChatEmptyState({ context }: { context: ChatSurfaceContext | null }) {
  return (
    <p data-testid="chat-empty" className="text-sm text-muted-foreground">
      {emptyChatSentence(context)}
    </p>
  );
}

export function ExampleChips({
  prompts,
  onPick,
}: {
  prompts: readonly string[];
  onPick: (prompt: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {prompts.map((prompt) => (
        <Button
          key={prompt}
          type="button"
          variant="outline"
          size="xs"
          onClick={() => onPick(prompt)}
        >
          {prompt}
        </Button>
      ))}
    </div>
  );
}

export function ChatHistoryList({
  threads,
  selectedId,
  onOpen,
  onRestore,
  onDeleteArchived,
}: {
  threads: readonly ChatThreadSummary[];
  selectedId: string | null;
  onOpen: (threadId: string) => void;
  onRestore: (threadId: string) => void;
  onDeleteArchived: (threadId: string) => void;
}) {
  const current = activeThreads(threads);
  const archived = archivedThreads(threads);

  return (
    <div className="flex max-h-56 flex-col gap-2 overflow-y-auto" data-testid="chat-history">
      {current.length === 0 ? (
        <p className="text-xs text-muted-foreground">No chats yet. Send a message to start one.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {current.map((thread) => (
            <li key={thread.id}>
              <button
                type="button"
                onClick={() => onOpen(thread.id)}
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
              <Button variant="ghost" size="xs" onClick={() => onRestore(thread.id)}>
                Restore
              </Button>
              <Button variant="ghost" size="xs" onClick={() => onDeleteArchived(thread.id)}>
                Delete
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ChatPanel({
  context,
  examples,
}: {
  context: ChatSurfaceContext | null;
  examples?: readonly string[];
}) {
  const session = useChatSession();
  const router = useRouter();
  const canvasActions = useOptionalCanvasActions();
  const publish = canvasActions?.publish;
  const {
    messages,
    approvals,
    decide,
    decisionError,
    draft,
    setDraft,
    status,
    freshHandovers,
    freshWorkspaces,
  } = session;
  const workspaceId = runWorkspaceIdOf(context);

  useEffect(() => {
    for (const handover of freshHandovers(messages)) {
      publish?.(handover);
    }
  }, [freshHandovers, messages, publish]);

  useEffect(() => {
    if (workspaceId !== null) return;

    for (const created of freshWorkspaces(messages)) {
      router.push(routes.workspace(created.id));
    }
  }, [freshWorkspaces, messages, router, workspaceId]);

  const selected = session.selected;
  const streaming = session.streaming;

  return (
    <Card className="flex h-full flex-col overflow-hidden p-0">
      <header className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium" data-testid="thread-title">
            {selected?.title ?? "New chat"}
          </p>
          <p className="text-xs text-muted-foreground">{statusLine(session.run, streaming)}</p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="outline"
            size="xs"
            onClick={() => void session.startNewChat(workspaceId ?? undefined)}
          >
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
                <DropdownMenuItem onSelect={session.startRename}>Rename</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void session.setArchived(selected.id, true)}>
                  Archive
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={session.askDelete}>Delete</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </header>

      {session.renaming && selected !== null ? (
        <form
          className="flex items-center gap-2 border-b border-border px-4 py-2"
          onSubmit={(event) => {
            event.preventDefault();
            void session.saveRename();
          }}
        >
          <Input
            value={session.titleDraft}
            onChange={(event) => session.setTitleDraft(event.target.value)}
            aria-label="Chat title"
            maxLength={CHAT_TITLE_MAX}
            autoFocus
            className="h-8"
          />
          <Button type="submit" size="xs">
            Save
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={session.cancelRename}>
            Cancel
          </Button>
        </form>
      ) : null}

      {session.confirmDelete && selected !== null ? (
        <div className="flex flex-col gap-2 border-b border-border px-4 py-2 text-sm">
          <p>
            Delete <span className="font-medium">“{selected.title}”</span>? This removes its
            transcript too.
          </p>
          <div className="flex gap-2">
            <Button variant="destructive" size="xs" onClick={() => void session.removeSelected()}>
              Delete
            </Button>
            <Button variant="ghost" size="xs" onClick={session.cancelDelete}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      <div className="border-b border-border px-4 py-2">
        <button
          type="button"
          className="flex w-full items-center justify-between text-xs font-medium text-muted-foreground"
          onClick={session.toggleHistory}
          aria-expanded={session.historyOpen}
        >
          <span>History</span>
          <span aria-hidden="true">{session.historyOpen ? "−" : "+"}</span>
        </button>

        {!session.historyOpen ? null : (
          <div className="mt-2">
            {session.listError === null ? null : (
              <p className="text-xs text-destructive">{session.listError}</p>
            )}
            <ChatHistoryList
              threads={session.threads}
              selectedId={session.selectedId}
              onOpen={(threadId) => void session.openThread(threadId)}
              onRestore={(threadId) => void session.setArchived(threadId, false)}
              onDeleteArchived={(threadId) => void session.removeArchived(threadId)}
            />
          </div>
        )}
      </div>

      {session.notice === null ? null : <ChatError error={session.notice} />}

      <MessageScrollerProvider autoScroll>
        <div className="min-h-0 flex-1">
          <MessageScroller>
            <MessageScrollerViewport aria-label="Conversation">
              <MessageScrollerContent className="gap-4 px-4 py-4">
                {session.loading ? (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Spinner />
                    Loading the conversation…
                  </p>
                ) : null}

                {!session.loading && messages.length === 0 ? (
                  <ChatEmptyState context={context} />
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

                {session.composerNotice === null ? null : (
                  <ChatError error={session.composerNotice} />
                )}

                {session.error === undefined ? null : <ChatError error={session.error} />}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
        </div>
      </MessageScrollerProvider>

      <div className="flex flex-col gap-2 border-t border-border p-3">
        {examples === undefined ? null : (
          <ExampleChips prompts={examples} onPick={(prompt) => setDraft(prompt)} />
        )}
        <ChatContextLine context={context} />
        <PromptInput
          value={draft}
          onValueChange={setDraft}
          onSubmit={(submission) => void session.send(submission, context)}
          onStop={() => void session.stopRun()}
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
