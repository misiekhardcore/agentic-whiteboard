"use client";

import { Card } from "@konopskidev/ui/components/card";
import type { AgentThread, AgentUiMessage } from "@v2/contracts";
import { useCallback, useEffect, useState } from "react";

import {
  applyAgentEvent,
  initialStateFromThread,
  readAgentEvents,
  toolSummary,
} from "./agent-stream";
import type { AgentPanelState } from "./agent-stream";

const EMPTY: AgentPanelState = {
  runId: null,
  messages: [],
  status: "idle",
  abortReason: null,
  activeTextId: null,
};

type ThreadLoad = { ok: true; thread: AgentThread } | { ok: false; error: string };

async function fetchThread(workspaceId: string): Promise<ThreadLoad> {
  try {
    const response = await fetch(
      `/api/agent/thread?workspaceId=${encodeURIComponent(workspaceId)}`,
      { cache: "no-store" },
    );

    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: unknown };
      return {
        ok: false,
        error: typeof body.error === "string" ? body.error : "The conversation could not be read.",
      };
    }

    return { ok: true, thread: (await response.json()) as AgentThread };
  } catch {
    return { ok: false, error: "The conversation could not be read." };
  }
}

function statusLine(state: AgentPanelState): string {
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

function Message({ message }: { message: AgentUiMessage }) {
  const mine = message.role === "user";

  return (
    <div className={mine ? "flex justify-end" : "flex flex-col gap-1"}>
      {message.parts.map((part, index) =>
        part.type === "tool-call" ? (
          <p
            key={`${part.toolCallId}-${index}`}
            className="w-fit rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground"
          >
            {toolSummary(part)}
          </p>
        ) : (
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
        ),
      )}
    </div>
  );
}

/**
 * The chat panel beside the editor. It holds no second copy of the
 * conversation: every mount reads the checkpoint, and the stream only paints
 * what the run is producing now.
 */
export function AgentPanel({ workspaceId }: { workspaceId: string }) {
  const [state, setState] = useState<AgentPanelState>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  const busy = sending || state.status === "running";

  const applyThread = useCallback((result: ThreadLoad) => {
    if (result.ok) {
      setState(initialStateFromThread(result.thread));
      setError(null);
    } else {
      setError(result.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;

    void fetchThread(workspaceId).then((result) => {
      if (active) applyThread(result);
    });

    return () => {
      active = false;
    };
  }, [applyThread, workspaceId]);

  async function refresh(): Promise<void> {
    applyThread(await fetchThread(workspaceId));
  }

  async function send(): Promise<void> {
    const text = draft.trim();
    if (text.length === 0 || busy) return;

    const messageId = crypto.randomUUID();
    setDraft("");
    setSending(true);
    setError(null);
    setState((previous) => ({
      ...previous,
      status: "running",
      messages: [
        ...previous.messages,
        { id: messageId, role: "user", parts: [{ type: "text", text }] },
      ],
    }));

    try {
      const response = await fetch("/api/agent/turns", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ workspaceId, messageId, text }),
      });

      const isStream = response.headers.get("content-type")?.includes("text/event-stream") ?? false;

      if (!response.ok || !isStream || response.body === null) {
        const body = (await response.json().catch(() => ({}))) as { error?: unknown };
        if (typeof body.error === "string") setError(body.error);
        await refresh();
        return;
      }

      for await (const event of readAgentEvents(response.body)) {
        setState((previous) => applyAgentEvent(previous, event));
      }

      // Reconcile with the checkpoint, which is the transcript of record.
      await refresh();
    } catch {
      setError("The stream was lost. Reload to read the conversation again.");
      await refresh();
    } finally {
      setSending(false);
    }
  }

  async function stop(): Promise<void> {
    if (state.runId === null) return;

    try {
      await fetch(`/api/agent/runs/${encodeURIComponent(state.runId)}/stop`, {
        method: "POST",
      });
    } finally {
      await refresh();
    }
  }

  return (
    <Card className="flex h-full min-h-[26rem] flex-col overflow-hidden p-0">
      <header className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <p className="text-sm font-medium">Agent</p>
          <p className="text-xs text-muted-foreground">{statusLine(state)}</p>
        </div>
        {state.status === "running" && state.runId !== null ? (
          <button
            type="button"
            onClick={() => void stop()}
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
        {!loading && state.messages.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Ask the agent to read this workspace&apos;s document.
          </p>
        ) : null}
        {state.messages.map((message) => (
          <Message key={message.id} message={message} />
        ))}
        {error === null ? null : (
          <p role="alert" className="text-sm text-destructive">
            {error}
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
          disabled={busy}
          placeholder={busy ? "The agent is working…" : "Ask about this document"}
          className="w-full resize-none rounded-md border border-border bg-background px-3 py-2 text-sm disabled:opacity-60"
        />
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">
            {busy ? "Waiting for this run to finish." : "Enter sends, Shift+Enter adds a line."}
          </span>
          <button
            type="submit"
            disabled={busy || draft.trim().length === 0}
            className="rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background disabled:opacity-50"
          >
            Send
          </button>
        </div>
      </form>
    </Card>
  );
}
