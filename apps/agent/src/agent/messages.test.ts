import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";

import { cancelledToolResults, toUiMessages, withPendingApprovals } from "./messages";

describe("the checkpoint-to-UI converter", () => {
  it("renders a tool call and its result as parts of one assistant message", () => {
    const messages = [
      new HumanMessage({ id: "m-1", content: "What does it say?" }),
      new AIMessage({
        id: "m-2",
        content: "",
        tool_calls: [{ id: "call-1", name: "doc_read", args: { workspaceId: "ws-1" } }],
      }),
      new ToolMessage({
        tool_call_id: "call-1",
        name: "doc_read",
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
            type: "tool-doc_read",
            toolCallId: "call-1",
            toolName: "doc_read",
            state: "output-available",
            input: { workspaceId: "ws-1" },
            output: { revision: "rev-1", blocks: [] },
          },
          { type: "text", text: "It says hello." },
        ],
      },
    ]);
  });

  it("shows the capability's name on the tool part", () => {
    const messages = [
      new AIMessage({
        id: "m-1",
        content: "",
        tool_calls: [{ id: "call-1", name: "doc_read", args: { workspaceId: "ws-1" } }],
      }),
      new ToolMessage({
        tool_call_id: "call-1",
        name: "doc_read",
        content: JSON.stringify({ revision: "rev-1", blocks: [] }),
      }),
    ];

    const [rendered] = toUiMessages(messages);
    if (rendered === undefined) throw new Error("the converter rendered no message");

    expect(rendered.parts[0]).toMatchObject({ type: "tool-doc_read", toolName: "doc_read" });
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

  it("keeps an update_plan call as a normal tool part on the merged reply", () => {
    const plan = {
      title: "Billing plan",
      steps: [{ title: "Read the document", status: "done" as const }],
    };
    const messages = [
      new HumanMessage({ id: "m-1", content: "Plan it." }),
      new AIMessage({
        id: "m-2",
        content: "",
        tool_calls: [{ id: "plan-1", name: "update_plan", args: plan }],
      }),
      new ToolMessage({
        tool_call_id: "plan-1",
        name: "update_plan",
        content: JSON.stringify({ ok: true, plan }),
      }),
      new AIMessage({ id: "m-3", content: "It is done." }),
    ];

    const parts = toUiMessages(messages).at(1)?.parts;
    expect(parts).toContainEqual({
      type: "tool-update_plan",
      toolCallId: "plan-1",
      toolName: "update_plan",
      state: "output-available",
      input: plan,
      output: { ok: true, plan },
    });
    expect(parts).toContainEqual({ type: "text", text: "It is done." });
    expect(parts?.some((part) => part.type === "data-plan")).toBe(false);
  });

  it("keeps the plan tool part when the turn stops right after update_plan", () => {
    const plan = {
      title: "Billing plan",
      steps: [{ title: "Read the document", status: "running" as const }],
    };
    const messages = [
      new HumanMessage({ id: "m-1", content: "Plan it." }),
      new AIMessage({
        id: "m-2",
        content: "",
        tool_calls: [{ id: "plan-1", name: "update_plan", args: plan }],
      }),
      new ToolMessage({
        tool_call_id: "plan-1",
        name: "update_plan",
        content: JSON.stringify({ ok: true, plan }),
      }),
    ];

    expect(toUiMessages(messages).at(1)?.parts).toContainEqual(
      expect.objectContaining({ type: "tool-update_plan", input: plan }),
    );
  });

  it("shows the panel artifact whole while the model reads the trimmed content", () => {
    const messages = [
      new AIMessage({
        id: "m-1",
        content: "",
        tool_calls: [{ id: "call-1", name: "canvas_create", args: { shapes: [] } }],
      }),
      new ToolMessage({
        tool_call_id: "call-1",
        name: "canvas_create",
        content: JSON.stringify({ ok: true, shapeIds: ["shape:card-1"] }),
        artifact: {
          ok: true,
          shapeIds: ["shape:card-1"],
          records: { shapes: [{ id: "shape:card-1" }], bindings: [], remove: [] },
        },
      }),
    ];

    expect(toUiMessages(messages).at(0)?.parts.at(0)).toMatchObject({
      output: {
        shapeIds: ["shape:card-1"],
        records: { shapes: [{ id: "shape:card-1" }], bindings: [], remove: [] },
      },
    });
  });

  it("shows a call without a result as still waiting for one", () => {
    const messages = [
      new AIMessage({
        id: "m-1",
        content: "",
        tool_calls: [{ id: "call-1", name: "doc_read", args: {} }],
      }),
    ];

    expect(toUiMessages(messages).at(0)?.parts.at(0)).toMatchObject({
      state: "input-available",
      type: "tool-doc_read",
    });
  });

  it("marks a parked call as awaiting approval in the transcript", () => {
    const messages = [
      new AIMessage({
        id: "m-1",
        content: "",
        tool_calls: [
          { id: "call-1", name: "workspace_archive", args: { workspaceId: "ws-1" } },
          { id: "call-2", name: "doc_read", args: {} },
        ],
      }),
    ];

    const rendered = withPendingApprovals(toUiMessages(messages), [
      {
        toolCallId: "call-1",
        description: "Archive a workspace; its document becomes read-only.",
        unavailableReason: null,
      },
    ]);

    expect(rendered.at(0)?.parts.at(0)).toMatchObject({
      type: "tool-workspace_archive",
      toolCallId: "call-1",
      state: "approval-requested",
      approval: {
        id: "call-1",
        descriptor: "Archive a workspace; its document becomes read-only.",
      },
    });
    expect(rendered.at(0)?.parts.at(1)).toMatchObject({
      toolCallId: "call-2",
      state: "input-available",
    });
  });

  it("keeps the reason a parked call cannot be answered on the approval", () => {
    const messages = [
      new AIMessage({
        id: "m-1",
        content: "",
        tool_calls: [{ id: "call-1", name: "workspace_archive", args: { workspaceId: "ws-1" } }],
      }),
    ];

    const rendered = withPendingApprovals(toUiMessages(messages), [
      {
        toolCallId: "call-1",
        description: "Archive a workspace; its document becomes read-only.",
        unavailableReason: "You no longer have access to this workspace.",
      },
    ]);

    expect(rendered.at(0)?.parts.at(0)).toMatchObject({
      state: "approval-requested",
      approval: {
        id: "call-1",
        unavailableReason: "You no longer have access to this workspace.",
      },
    });
  });

  it("shows a failed tool result as its error text, not as output", () => {
    const messages = [
      new AIMessage({
        id: "m-1",
        content: "",
        tool_calls: [{ id: "call-1", name: "doc_read", args: { workspaceId: "ws-1" } }],
      }),
      new ToolMessage({
        tool_call_id: "call-1",
        name: "doc_read",
        content: JSON.stringify({
          ok: false,
          code: "unavailable",
          error: "The document service is not answering.",
        }),
        artifact: {
          ok: false,
          code: "unavailable",
          error: "The document service is not answering.",
        },
        status: "error",
      }),
    ];

    const part = toUiMessages(messages).at(0)?.parts.at(0);
    expect(part).toMatchObject({
      state: "output-error",
      type: "tool-doc_read",
      errorText: "The document service is not answering.",
    });
    expect(part).not.toHaveProperty("output");
  });

  it("reads failure text from the content when a failed tool has no artifact", () => {
    const messages = [
      new AIMessage({
        id: "m-1",
        content: "",
        tool_calls: [{ id: "call-1", name: "doc_read", args: {} }],
      }),
      new ToolMessage({
        tool_call_id: "call-1",
        name: "doc_read",
        content: JSON.stringify({
          ok: false,
          code: "cancelled",
          error: "The call was cancelled before it produced a result.",
        }),
        status: "error",
      }),
    ];

    expect(toUiMessages(messages).at(0)?.parts.at(0)).toMatchObject({
      state: "output-error",
      errorText: "The call was cancelled before it produced a result.",
    });
  });
});

describe("the dangling-call repair", () => {
  it("closes only the calls that have no result", () => {
    const messages = [
      new AIMessage({
        content: "",
        tool_calls: [
          { id: "call-answered", name: "doc_read", args: {} },
          { id: "call-orphan", name: "doc_read", args: {} },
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
        tool_calls: [{ id: "call-1", name: "doc_read", args: {} }],
      }),
      new ToolMessage({ tool_call_id: "call-1", content: "{}" }),
    ];

    expect(cancelledToolResults(messages)).toEqual([]);
  });
});
