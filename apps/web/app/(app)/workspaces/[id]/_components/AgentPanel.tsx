"use client";

import { useChat } from "@ai-sdk/react";
import { Card } from "@konopskidev/ui/components/card";
import type { AgentThread } from "@v2/contracts";
import { DefaultChatTransport, getToolName } from "ai";
import type { UIMessage } from "ai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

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

    return (await response.json()) as AgentThread;
  } catch {
    return { error: "The conversation could not be read." };
  }
}

function statusLine(state: RunState, streaming: boolean): string {
  if (streaming && state.status !== "aborted") return "Working…";

  switch (state.status) {
    case "running":
      return "Working…";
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

function toolLabel(part: UIMessage["parts"][number]): string {
  const name = getToolName(part as never);
  const output = (part as { output?: unknown }).output;

  if (name === "doc.read") {
    return output === undefined ? "reading the document…" : "read the document";
  }

  return output === undefined ? `calling ${name}…` : `called ${name}`;
}

function Message({ message }: { message: UIMessage }) {
  const mine = message.role === "user";

  return (
    <div className={mine ? "flex justify-end" : "flex flex-col gap-1"}>
      {message.parts.map((part, index) =>
        part.type.startsWith("tool-") || part.type === "dynamic-tool" ? (
          <p
            key={`${part.type}-${index}`}
            className="w-fit rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground"
          >
            {toolLabel(part)}
          </p>
        ) : part.type === "text" ? (
          <p
            key={index}
            className={
              mine
                ? "max-w-[85%] whitespace-pre-wrap rounded-lg bg-foreground px-3 py-2 text-sm text-background"
                : "whitespace-pre-wrap text-sm"
            }
          >
            {part.text}
          </p>
        ) : null,
      )}
    </div>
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
  const [draft, setDraft] = useState("");
  const sent = useRef(false);

  const streaming = status === "submitted" || status === "streaming";

  const load = useCallback(async () => {
    const thread = await fetchThread(workspaceId);

    if ("error" in thread) {
      setThreadError(thread.error);
      setLoading(false);
      return;
    }

    setMessages(thread.messages);
    setRun({ runId: thread.runId, status: thread.status, abortReason: thread.abortReason });
    setThreadError(null);
    setLoading(false);
  }, [setMessages, workspaceId]);

  useEffect(() => {
    let active = true;

    void fetchThread(workspaceId).then((thread) => {
      if (!active) return;

      if ("error" in thread) {
        setThreadError(thread.error);
        setLoading(false);
        return;
      }

      setMessages(thread.messages);
      setRun({ runId: thread.runId, status: thread.status, abortReason: thread.abortReason });
      setThreadError(null);
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [setMessages, workspaceId]);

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

      setMessages(thread.messages);
      setRun({ runId: thread.runId, status: thread.status, abortReason: thread.abortReason });
      setThreadError(null);
    });
  }, [setMessages, streaming, workspaceId]);

  async function send(): Promise<void> {
    const text = draft.trim();
    if (text.length === 0 || streaming) return;

    setDraft("");
    setThreadError(null);
    sent.current = true;
    await sendMessage({ text, messageId: crypto.randomUUID() });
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
    <Card className="flex h-full min-h-[26rem] flex-col overflow-hidden p-0">
      <header className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <p className="text-sm font-medium">Agent</p>
          <p className="text-xs text-muted-foreground">{statusLine(run, streaming)}</p>
        </div>
        {streaming || run.status === "running" ? (
          <button
            type="button"
            onClick={() => void stopRun()}
            className="rounded-md border border-border px-2 py-1 text-xs font-medium"
          >
            Stop
          </button>
        ) : null}
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading the conversation…</p>
        ) : null}
        {!loading && messages.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Ask the agent to read this workspace&apos;s document.
          </p>
        ) : null}
        {messages.map((message) => (
          <Message key={message.id} message={message} />
        ))}
        {threadError === null ? null : (
          <p role="alert" className="text-sm text-destructive">
            {threadError}
          </p>
        )}
        {error === undefined ? null : (
          <p role="alert" className="text-sm text-destructive">
            {error.message}
          </p>
        )}
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
        className="border-t border-border px-3 py-3"
      >
        <label htmlFor="agent-message" className="sr-only">
          Message the agent
        </label>
        <textarea
          id="agent-message"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
          rows={3}
          disabled={streaming}
          placeholder={streaming ? "The agent is working…" : "Ask about this document"}
          className="w-full resize-none rounded-md border border-border bg-background px-3 py-2 text-sm disabled:opacity-60"
        />
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">
            {streaming
              ? "Waiting for this run to finish."
              : "Enter sends, Shift+Enter adds a line."}
          </span>
          <button
            type="submit"
            disabled={streaming || draft.trim().length === 0}
            className="rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background disabled:opacity-50"
          >
            Send
          </button>
        </div>
      </form>
    </Card>
  );
}
