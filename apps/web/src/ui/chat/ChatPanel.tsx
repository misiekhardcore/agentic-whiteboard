"use client";

import { ChatError } from "@konopskidev/ui/components/ai/chat-error";
import { PromptInput } from "@konopskidev/ui/components/ai/prompt-input";
import { TypingIndicator } from "@konopskidev/ui/components/ai/typing-indicator";
import { Button } from "@konopskidev/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@konopskidev/ui/components/dropdown-menu";
import { Input } from "@konopskidev/ui/components/input";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
} from "@konopskidev/ui/components/message-scroller";
import { Spinner } from "@konopskidev/ui/components/spinner";
import { planById } from "@v2/capabilities";
import { CHAT_TITLE_MAX } from "@v2/contracts";
import type { AgentThread } from "@v2/contracts";
import type { UIMessage } from "ai";
import { Plus, Square } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { answerShowsContent } from "./agent-transcript";
import { ApprovalCard } from "./ApprovalCard";
import { useOptionalCanvasActions } from "./CanvasActions";
import { runWorkspaceIdOf } from "./chat-context";
import type { ChatSurfaceContext } from "./chat-context";
import { useChatSession } from "./chat-session";
import { ChatHistoryList } from "./ChatHistoryList";
import { ChatMessage } from "./ChatMessage";
import { BranchOriginLink, ChatContextLine, ChatEmptyState, ExampleChips } from "./ChatPromptParts";
import { composerHint } from "./composer-hint";
import { QueuedPromptList } from "./QueuedPromptList";
import { threadActions } from "./thread-actions";

import { routes } from "@/src/routes";
import { fetchRunBudget } from "@/src/ui/agent/chat-client";
import type { RunBudgetPayload } from "@/src/ui/agent/chat-client";
import { UpgradeDialog } from "@/src/ui/billing/UpgradeDialog";
import { ConfirmAction } from "@/src/ui/ConfirmAction";
import { useChatReadAloud } from "@/src/ui/speech/useChatReadAloud";
import { useDictation } from "@/src/ui/speech/useDictation";

function BranchJump({
  target,
  ready,
  onDone,
}: {
  target: { threadId: string; messageId: string } | null;
  ready: boolean;
  onDone: () => void;
}) {
  const { scrollToMessage } = useMessageScroller();

  useEffect(() => {
    if (target === null || !ready) return;

    scrollToMessage(target.messageId, { align: "center", behavior: "smooth" });
    onDone();
  }, [onDone, ready, scrollToMessage, target]);

  return null;
}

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
      return state.abortReason === "out-of-credits"
        ? "Stopped: the run used the credits it reserved. The work so far is kept."
        : "Stopped by you.";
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
    readAloudError,
  } = session;
  const speech = useChatReadAloud(session);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const dictation = useDictation({ onDraftChange: setDraft, textareaRef });
  const workspaceId = runWorkspaceIdOf(context);
  const [credits, setCredits] = useState<RunBudgetPayload | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const next = await fetchRunBudget();
      if (!cancelled && !("error" in next)) setCredits(next);
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [session.streaming, session.selectedId, session.run.status]);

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

  const [branchJump, setBranchJump] = useState<{ threadId: string; messageId: string } | null>(
    null,
  );
  const [queueExpanded, setQueueExpanded] = useState(false);
  const selected = session.selected;
  const streaming = session.streaming;
  const hint = composerHint({
    isListening: dictation.isListening,
    busy: streaming,
    dictationSupported: dictation.supported,
    readAloudSupported: speech.supported,
  });
  const currentPlan = credits === null ? null : planById(credits.budget.planId);
  const branchedFrom = selected?.branchedFrom ?? null;
  const forkMessageId = branchedFrom?.messageId ?? null;
  const forkIndex =
    forkMessageId === null ? -1 : messages.findIndex((message) => message.id === forkMessageId);
  const branchJumpReady =
    branchJump !== null &&
    session.selectedId === branchJump.threadId &&
    !session.loading &&
    messages.some((message) => message.id === branchJump.messageId);
  const actions = threadActions(selected);
  const confirming =
    session.confirmAction === null
      ? null
      : (actions.find((action) => action.id === session.confirmAction) ?? null);
  const question = confirming?.confirmation ?? null;
  const title = session.historyOpen ? "Conversations" : (selected?.title ?? "New chat");
  const subtitle = session.historyOpen
    ? "Open a chat to continue it, or start a new one."
    : statusLine(session.run, streaming);

  const creditsExhausted = credits !== null && !credits.budget.allowed;
  const promptStatus = streaming ? "submitted" : status;
  const sendLabel = streaming ? "Queue prompt" : "Send";

  return (
    <div data-testid="chat-panel" className="flex h-full min-h-0 stack card p-6">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate" data-testid="thread-title">
            {title}
          </p>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            onClick={() => {
              if (dictation.isListening) dictation.discard();
              void session.startNewChat(workspaceId ?? undefined);
            }}
          >
            <Plus aria-hidden />
            New conversation
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Chat menu">
                ⋯
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {actions.map((action) => (
                <DropdownMenuItem
                  key={action.id}
                  variant={action.destructive ? "destructive" : "default"}
                  onSelect={() => {
                    if (action.id === "history") session.openHistory();
                    if (action.id === "rename") session.startRename();
                    if (action.id === "archive" || action.id === "delete") {
                      session.askThreadAction(action.id);
                    }
                  }}
                >
                  {action.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {!!session.renaming && selected !== null && (
        <form
          className="flex items-center gap-2"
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
      )}

      {question !== null && (
        <ConfirmAction
          showTrigger={false}
          open
          onOpenChange={(open) => {
            if (!open) session.cancelThreadAction();
          }}
          title={question.title}
          description={question.description}
          confirmLabel={question.confirmLabel}
          pendingLabel={question.pendingLabel}
          confirmVariant={confirming?.destructive ? "destructive" : "default"}
          onConfirm={session.confirmThreadAction}
        />
      )}

      {!!session.historyOpen && (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
          {session.listError !== null && (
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
      {!session.historyOpen && (
        <>
          {branchedFrom !== null && (
            <BranchOriginLink
              onOpen={() => {
                setBranchJump({
                  threadId: branchedFrom.threadId,
                  messageId: branchedFrom.messageId,
                });
                void session.openThread(branchedFrom.threadId);
              }}
            />
          )}

          {session.notice !== null && <ChatError error={session.notice} />}

          <MessageScrollerProvider autoScroll>
            <BranchJump
              target={branchJump}
              ready={branchJumpReady}
              onDone={() => setBranchJump(null)}
            />
            <div className="min-h-0 flex-1">
              <MessageScroller>
                <MessageScrollerViewport aria-label="Conversation">
                  <MessageScrollerContent className="px-6">
                    {!!session.loading && (
                      <p className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Spinner />
                        Loading the conversation…
                      </p>
                    )}

                    {(!!session.loading || messages.length === 0) && (
                      <ChatEmptyState context={context} />
                    )}

                    {messages.map((message, index) => {
                      const copied = forkIndex !== -1 && index <= forkIndex;
                      const newest = index === messages.length - 1;
                      const editMessage = streaming || copied ? undefined : session.editMessage;
                      const branchFrom = streaming
                        ? undefined
                        : (chosen: UIMessage) => void session.branchFrom(chosen, context);
                      const retryReply =
                        newest && !copied && session.run.status === "failed"
                          ? () => void session.retryReply(message, context)
                          : undefined;

                      return (
                        <MessageScrollerItem key={message.id} messageId={message.id}>
                          <ChatMessage
                            message={message}
                            copied={copied}
                            forkPoint={message.id === forkMessageId}
                            editing={session.editingMessageId === message.id}
                            branching={session.branching === message.id}
                            onEdit={editMessage}
                            onBranch={branchFrom}
                            onRead={speech.reader}
                            onRetry={retryReply}
                            onStop={speech.cancel}
                            speaking={speech.speakingId === message.id}
                          />
                        </MessageScrollerItem>
                      );
                    })}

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

                    {decisionError !== null && <ChatError error={decisionError} />}

                    <TypingIndicator status={status} hasContent={answerShowsContent(messages)} />

                    {session.composerNotice !== null && (
                      <ChatError error={session.composerNotice} />
                    )}

                    {!!session.error && <ChatError error={session.error} />}
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
              </MessageScroller>
            </div>
          </MessageScrollerProvider>

          <div className="stack-tight">
            <ChatContextLine context={context} />
            {!!creditsExhausted && credits !== null && (
              <div
                className="stack rounded-md border border-dashed p-4"
                data-testid="credits-exhausted"
              >
                <p className="text-sm">{credits.message}</p>
                {credits.budget.upgrade === null || currentPlan === null ? (
                  <Button asChild size="sm" className="self-start">
                    <Link href={routes.dashboardBilling}>Open Billing</Link>
                  </Button>
                ) : (
                  <UpgradeDialog
                    planName={currentPlan.name}
                    message={credits.message ?? ""}
                    upgrade={credits.budget.upgrade}
                    trigger={
                      <Button size="sm" className="self-start">
                        Upgrade to {credits.budget.upgrade.name}
                      </Button>
                    }
                  />
                )}
              </div>
            )}
            <QueuedPromptList
              items={session.queueItems}
              paused={session.queuePaused}
              expanded={queueExpanded}
              onToggleExpanded={() => setQueueExpanded((value) => !value)}
              onResume={() => void session.resumeQueue()}
              onReorder={(ids) => void session.reorderQueuedPrompts(ids)}
              onEdit={(itemId, text) => void session.editQueuedPrompt(itemId, text)}
              onRemove={(itemId) => void session.removeQueuedPrompt(itemId)}
              onSendNow={(itemId) => void session.sendQueuedNow(itemId)}
            />
            {!creditsExhausted && (
              <div className="relative">
                <PromptInput
                  textareaRef={textareaRef}
                  value={draft}
                  onValueChange={setDraft}
                  onSubmit={(submission) => {
                    if (dictation.isListening) dictation.commit();
                    void session.send(submission, context);
                  }}
                  onStop={speech.stopPrompt}
                  status={promptStatus}
                  {...(dictation.supported
                    ? {
                        voiceInput: true,
                        listening: dictation.isListening,
                        onListeningChange: dictation.toggle,
                      }
                    : {})}
                  readAloud={speech.enabled}
                  onReadAloudChange={speech.toggle}
                  labels={{
                    message: "Message the agent",
                    send: sendLabel,
                    stop: "Stop the run",
                    read: "Turn on read aloud",
                    stopReading: "Turn off read aloud",
                    stopVoice: "Stop dictation",
                    voice: "Start dictation",
                  }}
                  allowAttachments={false}
                />
                {!!streaming && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="absolute right-10 bottom-0 rounded-full shadow"
                    aria-label="Stop the run"
                    onClick={() => {
                      speech.cancel();
                      void session.stopRun();
                    }}
                  >
                    <Square aria-hidden />
                  </Button>
                )}
              </div>
            )}
            <p className="text-sm text-muted-foreground">{hint}</p>
            {dictation.error !== null && <ChatError error={dictation.error} />}
            {readAloudError !== null && <ChatError error={readAloudError} />}
            {examples !== undefined && (
              <ExampleChips
                disabled={dictation.isListening}
                prompts={examples}
                onPick={(prompt) => setDraft(prompt)}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}
