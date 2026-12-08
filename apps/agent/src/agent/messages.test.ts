import { AIMessage, HumanMessage, isToolMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";

import {
  cancelledToolResults,
  CHARS_PER_TOKEN,
  estimateTokens,
  MESSAGE_OVERHEAD,
  trimMessages,
  toUiMessages,
} from "./messages";

describe("the checkpoint-to-UI converter", () => {
  it("renders a tool call and its result as parts of one assistant message", () => {
    const messages = [
      new HumanMessage({ id: "m-1", content: "What does it say?" }),
      new AIMessage({
        id: "m-2",
        content: "",
        tool_calls: [{ id: "call-1", name: "doc.read", args: { workspaceId: "ws-1" } }],
      }),
      new ToolMessage({
        tool_call_id: "call-1",
        name: "doc.read",
        content: JSON.stringify({ revision: "rev-1", blocks: [] }),
      }),
      new AIMessage({ id: "m-3", content: "It says hello." }),
    ];

    expect(toUiMessages(messages)).toEqual([
      {
        id: "m-1",
        role: "user",
        parts: [{ type: "text", text: "What does it say?" }],
      },
      {
        id: "m-2",
        role: "assistant",
        parts: [
          {
            type: "tool-doc.read",
            toolCallId: "call-1",
            toolName: "doc.read",
            state: "output-available",
            input: { workspaceId: "ws-1" },
            output: { revision: "rev-1", blocks: [] },
          },
          { type: "text", text: "It says hello." },
        ],
      },
    ]);
  });

  it("keeps the model's thinking ahead of its answer", () => {
    const messages = [
      new HumanMessage({ id: "m-1", content: "What does it say?" }),
      new AIMessage({
        id: "m-2",
        content: "It says hello.",
        additional_kwargs: { reasoning_content: "Read the document first." },
      }),
    ];

    expect(toUiMessages(messages)).toEqual([
      {
        id: "m-1",
        role: "user",
        parts: [{ type: "text", text: "What does it say?" }],
      },
      {
        id: "m-2",
        role: "assistant",
        parts: [
          { type: "reasoning", text: "Read the document first.", state: "done" },
          { type: "text", text: "It says hello." },
        ],
      },
    ]);
  });

  it("shows a call without a result as still waiting for one", () => {
    const messages = [
      new AIMessage({
        id: "m-1",
        content: "",
        tool_calls: [{ id: "call-1", name: "doc.read", args: {} }],
      }),
    ];

    expect(toUiMessages(messages).at(0)?.parts.at(0)).toMatchObject({
      state: "input-available",
      type: "tool-doc.read",
    });
  });
});

describe("the model's view", () => {
  const body = (tokens: number) => "x".repeat(Math.ceil(tokens * CHARS_PER_TOKEN));

  it("counts tokens, not characters", () => {
    expect(estimateTokens(new HumanMessage(body(1_000)))).toBe(1_000 + MESSAGE_OVERHEAD);
    expect(estimateTokens(new HumanMessage(body(8_000)))).toBeGreaterThan(7_000);
  });

  it("counts a tool call's arguments and the model's own reasoning", () => {
    const call = new AIMessage({
      content: "",
      tool_calls: [{ id: "call-1", name: "doc.read", args: { view: { query: body(100) } } }],
    });
    const reasoning = new AIMessage({
      content: "",
      additional_kwargs: { reasoning_content: body(200) },
    });

    expect(estimateTokens(call)).toBeGreaterThan(estimateTokens(new AIMessage("")));
    expect(estimateTokens(reasoning)).toBeGreaterThan(150);
  });

  it("keeps the longest suffix that starts a turn within the budget", () => {
    const messages = [
      new HumanMessage(body(100)),
      new AIMessage(body(100)),
      new HumanMessage(body(100)),
      new AIMessage(body(100)),
    ];

    const kept = trimMessages(messages, { maxTokens: 220 });

    expect(kept.map((message) => message.getType())).toEqual(["human", "ai"]);
    expect(kept.map((message) => message.content)).toEqual([body(100), body(100)]);
  });

  it("never starts the view in the middle of a turn", () => {
    const messages = [
      new HumanMessage(body(2)),
      new AIMessage({
        content: "",
        tool_calls: [{ id: "call-1", name: "doc.read", args: {} }],
      }),
      new ToolMessage({ tool_call_id: "call-1", content: body(100) }),
      new HumanMessage(body(2)),
    ];

    const kept = trimMessages(messages, { maxTokens: 60 });

    expect(kept.map((message) => message.getType())).toEqual(["human"]);
  });

  it("digests every tool result older than the newest two", () => {
    const result = (toolCallId: string) =>
      new ToolMessage({
        tool_call_id: toolCallId,
        name: "doc.read",
        content: JSON.stringify({ ok: true, blocks: body(40) }),
      });
    const messages = [
      new HumanMessage("Read it."),
      new AIMessage({
        content: "",
        tool_calls: [
          { id: "call-1", name: "doc.read", args: {} },
          { id: "call-2", name: "doc.read", args: {} },
          { id: "call-3", name: "doc.read", args: {} },
        ],
      }),
      result("call-1"),
      result("call-2"),
      result("call-3"),
    ];

    const kept = trimMessages(messages, { maxTokens: 5_000, keepResults: 2 }).filter(isToolMessage);

    expect(kept[0]?.content).toContain("result omitted");
    expect(kept[0]?.content).toContain("doc.read");
    expect(kept[1]?.content).toBe(messages[3]?.content);
    expect(kept[2]?.content).toBe(messages[4]?.content);
  });

  it("keeps a failed tool result readable instead of digesting it", () => {
    const failed = new ToolMessage({
      tool_call_id: "call-1",
      name: "doc.read",
      content: JSON.stringify({
        ok: false,
        code: "unavailable",
        error: "The document is unavailable right now.",
      }),
      status: "error",
    });
    const messages = [
      new HumanMessage("Read it."),
      new AIMessage({
        content: "",
        tool_calls: [
          { id: "call-1", name: "doc.read", args: {} },
          { id: "call-2", name: "doc.read", args: {} },
          { id: "call-3", name: "doc.read", args: {} },
        ],
      }),
      failed,
      new ToolMessage({ tool_call_id: "call-2", name: "doc.read", content: "{}" }),
      new ToolMessage({ tool_call_id: "call-3", name: "doc.read", content: "{}" }),
    ];

    const kept = trimMessages(messages, { maxTokens: 5_000, keepResults: 2 }).filter(isToolMessage);

    expect(kept[0]?.content).toContain("unavailable");
  });

  it("cuts a single tool result down to the per-result cap", () => {
    const huge = new ToolMessage({
      tool_call_id: "call-1",
      name: "doc.read",
      content: JSON.stringify({ ok: true, blocks: body(5_000) }),
    });

    const kept = trimMessages([new HumanMessage("Read it."), huge], {
      maxTokens: 3_000,
      resultTokens: 1_200,
    }).filter(isToolMessage);

    expect(estimateTokens(kept[0]!)).toBeLessThan(1_300);
    expect(kept[0]?.content).toContain('"truncated":true');
  });

  it("cuts a request longer than the whole budget and says where", () => {
    const kept = trimMessages([new HumanMessage(body(5_000))], { maxTokens: 1_000 });

    expect(kept).toHaveLength(1);
    const content = kept[0]?.content;
    expect(typeof content === "string" && content.includes("…[truncated]")).toBe(true);
    expect(estimateTokens(kept[0]!)).toBeLessThan(1_020);
  });
});

describe("the dangling-call repair", () => {
  it("closes only the calls that have no result", () => {
    const messages = [
      new AIMessage({
        content: "",
        tool_calls: [
          { id: "call-answered", name: "doc.read", args: {} },
          { id: "call-orphan", name: "doc.read", args: {} },
        ],
      }),
      new ToolMessage({ tool_call_id: "call-answered", content: "{}" }),
    ];

    const repairs = cancelledToolResults(messages, () => "repair-1");

    expect(repairs).toHaveLength(1);
    expect(repairs[0]).toMatchObject({ tool_call_id: "call-orphan", status: "error" });
  });

  it("is quiet when every call has a result", () => {
    const messages = [
      new AIMessage({
        content: "",
        tool_calls: [{ id: "call-1", name: "doc.read", args: {} }],
      }),
      new ToolMessage({ tool_call_id: "call-1", content: "{}" }),
    ];

    expect(cancelledToolResults(messages)).toEqual([]);
  });
});
