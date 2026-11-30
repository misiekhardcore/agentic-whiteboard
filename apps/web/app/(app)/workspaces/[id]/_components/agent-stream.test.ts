import type { AgentUiEvent } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import {
  applyAgentEvent,
  initialStateFromThread,
  readAgentEvents,
  toolSummary,
} from "./agent-stream";

describe("the agent panel's stream reducer", () => {
  it("folds text deltas and a tool result into one assistant message", () => {
    let state = initialStateFromThread({
      runId: "run-1",
      messages: [{ id: "message-1", role: "user", parts: [{ type: "text", text: "Read it." }] }],
      status: "idle",
      abortReason: null,
    });

    const events: AgentUiEvent[] = [
      { type: "start", messageId: "assistant-1" },
      { type: "text-start", id: "assistant-1" },
      { type: "text-delta", id: "assistant-1", delta: "Let me " },
      { type: "text-delta", id: "assistant-1", delta: "read it." },
      { type: "text-end", id: "assistant-1" },
      {
        type: "tool-input-available",
        toolCallId: "call-1",
        toolName: "doc.read",
        input: { workspaceId: "ws-1" },
      },
      {
        type: "tool-output-available",
        toolCallId: "call-1",
        output: { ok: true, revision: "rev-1", blocks: [{ id: "block-1" }, { id: "block-2" }] },
      },
      { type: "finish", status: "idle" },
    ];

    for (const event of events) state = applyAgentEvent(state, event);

    expect(state.status).toBe("idle");
    expect(state.messages).toHaveLength(2);
    expect(state.messages[1]).toEqual({
      id: "assistant-1",
      role: "assistant",
      parts: [
        { type: "text", text: "Let me read it." },
        {
          type: "tool-call",
          toolCallId: "call-1",
          toolName: "doc.read",
          input: { workspaceId: "ws-1" },
          output: { ok: true, revision: "rev-1", blocks: [{ id: "block-1" }, { id: "block-2" }] },
        },
      ],
    });
  });

  it("says why an aborted run stopped", () => {
    const state = applyAgentEvent(
      initialStateFromThread({
        runId: "run-1",
        messages: [],
        status: "running",
        abortReason: null,
      }),
      { type: "finish", status: "aborted", reason: "membership-removed" },
    );

    expect(state).toMatchObject({ status: "aborted", abortReason: "membership-removed" });
  });

  it("summarizes a read as a count while it runs and after it answers", () => {
    const pending = {
      type: "tool-call" as const,
      toolCallId: "call-1",
      toolName: "doc.read",
      input: { workspaceId: "ws-1" },
    };

    expect(toolSummary(pending)).toBe("Reading the document…");
    expect(
      toolSummary({
        ...pending,
        output: { ok: true, revision: "rev-1", blocks: [{ id: "one" }, { id: "two" }] },
      }),
    ).toBe("Read 2 blocks");
    expect(
      toolSummary({
        ...pending,
        output: { ok: false, code: "unavailable", error: "The document is unavailable." },
      }),
    ).toBe("The document is unavailable.");
  });
});

describe("the agent panel's event reader", () => {
  it("reads one event per data line across chunk boundaries", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode('data: {"type":"text-delta","id":"a","delta":"he'),
        );
        controller.enqueue(
          new TextEncoder().encode(
            'll"}\n\ndata: {"type":"finish","status":"idle"}\n\ndata: [DONE]\n\n',
          ),
        );
        controller.close();
      },
    });

    const events: AgentUiEvent[] = [];
    for await (const event of readAgentEvents(body)) events.push(event);

    expect(events).toEqual([
      { type: "text-delta", id: "a", delta: "hell" },
      { type: "finish", status: "idle" },
    ]);
  });
});
