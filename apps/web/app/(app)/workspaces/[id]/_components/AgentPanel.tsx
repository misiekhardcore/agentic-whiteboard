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
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@konopskidev/ui/components/empty";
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
import type { AgentApprovalView, AgentThread, ApprovalDecision } from "@v2/contracts";
import { DefaultChatTransport } from "ai";
import type { UIMessage } from "ai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { actionTextOf, answerShowsContent } from "./agent-transcript";
import { ApprovalCard } from "./ApprovalCard";
import { canvasHandoversOf } from "./canvas-handover";
import { useCanvasActions } from "./CanvasActions";

function textOf(message: UIMessage): string {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");
}

type RunState = Pick<AgentThread, "runId" | "status" | "abortReason">;

const NO_RUN: RunState = { runId: null, status: "idle", abortReason: null };

async function fetchThread(workspaceId: string): Promise<AgentThread | { error: string }> {
  try {
    const response = await fetch(
      `/api/agent/thread?workspaceId=${encodeURIComponent(workspaceId)}`,
      { cache: "no-store" },
    );

    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: unknown };
      return {
        error: typeof body.error === "string" ? body.error : "The conversation could not be read.",
      };
    }

    const thread = (await response.json()) as AgentThread;

    // The agent service is deployed on its own; a body from a build that
    // predates parked calls has no list, and a missing list is not a reason to
    // take the whole workspace out.
    return { ...thread, approvals: thread.approvals ?? [] };
  } catch {
    return { error: "The conversation could not be read." };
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

/** The library types its row against the SDK's tool unions; this picks them out. */
function isToolPart(part: UIMessage["parts"][number]): part is ToolPart {
  return part.type === "dynamic-tool" || part.type.startsWith("tool-");
}

/** The browser's clipboard writes it; the row reports its own confirmation. */
async function copyMessage(value: string): Promise<void> {
  await navigator.clipboard.writeText(value);
}

/**
 * The row's props intersect its string callback with React's clipboard
 * handler of the same name, so no single signature satisfies the declaration;
 * the component calls this with the message text, never with an event.
 */
const copyAction = copyMessage as unknown as MessageActionsProps["onCopy"];

/** A second press replaces the reading instead of queueing behind the first. */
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

            // A model that thinks before answering streams reasoning first; one
            // that does not sends no reasoning part at all.
            if (part.type === "reasoning") {
              return <Reasoning key={index} part={part} />;
            }

            // The design system reads the SDK's own tool parts, so the row keeps
            // every state the stream can deliver without a second protocol here.
            if (isToolPart(part)) {
              return <Tool key={index} part={part} />;
            }

            return null;
          })}
        </MessageGroup>

        {/* Copy and read aloud are the actions this panel can answer without
            state: the rest of the row needs votes and re-runs the app does not
            keep, and an unwired action is absent rather than dead. */}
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

/**
 * The chat panel beside the editor. It holds no second copy of the
 * conversation: every mount reads the checkpoint, the stream only paints what
 * the run is producing now, and a finished turn reconciles against the
 * checkpoint again.
 */
export function AgentPanel({ workspaceId }: { workspaceId: string }) {
  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/agent/turns",
        prepareSendMessagesRequest: ({ messages, messageId }) => {
          const last = messages.at(-1);
          return {
            body: {
              workspaceId,
              messageId: messageId ?? last?.id ?? "",
              text: last === undefined ? "" : textOf(last),
            },
          };
        },
      }),
    [workspaceId],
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
  const sent = useRef(false);
  const { publish } = useCanvasActions();
  const published = useRef(new Set<string>());

  const streaming = status === "submitted" || status === "streaming";

  /** A checkpoint replay must not republish what the board already applied. */
  const remember = useCallback((loaded: readonly UIMessage[]) => {
    for (const handover of canvasHandoversOf(loaded)) published.current.add(handover.id);
  }, []);

  // Publication cannot be gated on `streaming`: a fast turn can deliver its
  // whole stream — and leave streaming — in one render batch. Watching the
  // messages for ids not seen before publishes exactly once either way.
  useEffect(() => {
    for (const handover of canvasHandoversOf(messages)) {
      if (published.current.has(handover.id)) continue;

      published.current.add(handover.id);
      publish(handover);
    }
  }, [messages, publish]);

  const load = useCallback(async () => {
    const thread = await fetchThread(workspaceId);

    if ("error" in thread) {
      setThreadError(thread.error);
      setLoading(false);
      return;
    }

    remember(thread.messages);
    setMessages(thread.messages);
    setApprovals(thread.approvals);
    setRun({ runId: thread.runId, status: thread.status, abortReason: thread.abortReason });
    setThreadError(null);
    setLoading(false);
  }, [remember, setMessages, workspaceId]);

  useEffect(() => {
    let active = true;

    void fetchThread(workspaceId).then((thread) => {
      if (!active) return;

      if ("error" in thread) {
        setThreadError(thread.error);
        setLoading(false);
        return;
      }

      remember(thread.messages);
      setMessages(thread.messages);
      setApprovals(thread.approvals);
      setRun({ runId: thread.runId, status: thread.status, abortReason: thread.abortReason });
      setThreadError(null);
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [remember, setMessages, workspaceId]);

  // The terminal state is on the run row, so a finished stream re-reads the
  // thread instead of trusting the socket's last event.
  useEffect(() => {
    if (!sent.current || streaming) return;
    sent.current = false;

    void fetchThread(workspaceId).then((thread) => {
      if ("error" in thread) {
        setThreadError(thread.error);
        return;
      }

      remember(thread.messages);
      setMessages(thread.messages);
      setApprovals(thread.approvals);
      setRun({ runId: thread.runId, status: thread.status, abortReason: thread.abortReason });
      setThreadError(null);
    });
  }, [remember, setMessages, streaming, workspaceId]);

  async function send(submission: { text: string; files: readonly File[] }): Promise<void> {
    if (submission.text.length === 0 || streaming) return;

    // A turn carries text only, so an attachment is refused instead of being
    // dropped on the way to the agent.
    if (submission.files.length > 0) {
      setComposerNotice("Attachments are not supported yet. Send the text on its own.");
      return;
    }

    setDraft("");
    setComposerNotice(null);
    setThreadError(null);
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

  return (
    <Card className="flex h-full flex-col overflow-hidden p-0">
      <header className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <p className="text-sm font-medium">Agent</p>
          <p className="text-xs text-muted-foreground">{statusLine(run, streaming)}</p>
        </div>
        {/* The composer's own stop button covers this tab; this one covers a run
            another tab or a reload left live on the server. */}
        {run.status === "running" && !streaming ? (
          <Button variant="outline" size="xs" onClick={() => void stopRun()}>
            Stop
          </Button>
        ) : null}
      </header>

      {/* Follow the tail: a new message or a parked approval card pulls the view
          down while the reader is at the end, and leaves it alone once they have
          scrolled up. */}
      <MessageScrollerProvider autoScroll>
        {/* The scroller fills its parent, so the card's spare height has to be
            this box's, or the composer would be pushed out of the card. */}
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
                        Ask the agent to read this workspace&apos;s document.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : null}

                {messages.map((message) => (
                  <MessageScrollerItem key={message.id} messageId={message.id}>
                    <MessageView message={message} />
                  </MessageScrollerItem>
                ))}

                {/* A parked write is part of the conversation: a reload reads it
                    from the thread, never from the socket that showed it. */}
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
