import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";

import { cancelledToolResults, trimMessages, toUiMessages } from "./messages";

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
  it("keeps the newest messages within the budget", () => {
    const messages = [
      new HumanMessage("a".repeat(100)),
      new AIMessage("b".repeat(100)),
      new HumanMessage("newest"),
    ];

    expect(trimMessages(messages, 150).map((message) => message.content)).toEqual([
      "b".repeat(100),
      "newest",
    ]);
  });

  it("never starts with a tool result whose call was trimmed", () => {
    const messages = [
      new HumanMessage("old"),
      new AIMessage({
        content: "",
        tool_calls: [{ id: "call-1", name: "doc.read", args: {} }],
      }),
      new ToolMessage({ tool_call_id: "call-1", content: "x".repeat(200) }),
      new HumanMessage("newest"),
    ];

    expect(trimMessages(messages, 10).map((message) => message.getType())).toEqual(["human"]);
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
