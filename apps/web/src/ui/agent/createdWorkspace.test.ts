import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";

import { createdWorkspacesOf, workspacesToEnter } from "./createdWorkspace";

function message(parts: UIMessage["parts"]): UIMessage {
  return { id: "message-1", role: "assistant", parts };
}

describe("the workspace a conversation created", () => {
  it("reads the capability's own output from the create tool", () => {
    const messages = [
      message([
        {
          type: "tool-workspace_create",
          toolCallId: "call-1",
          state: "output-available",
          input: {},
          output: { workspace: { id: "ws-new", name: "Billing revamp", status: "PLANNING" } },
        },
      ]),
    ];

    expect(createdWorkspacesOf(messages)).toEqual([{ id: "ws-new", name: "Billing revamp" }]);
  });

  it("ignores a create that has not finished, a different tool and a refusal", () => {
    expect(
      createdWorkspacesOf([
        message([
          {
            type: "tool-workspace_create",
            toolCallId: "call-1",
            state: "input-available",
            input: { name: "Billing revamp" },
          },
          {
            type: "tool-doc_read",
            toolCallId: "call-2",
            state: "output-available",
            input: {},
            output: { workspace: { id: "ws-other", name: "Other" } },
          },
          {
            type: "tool-workspace_create",
            toolCallId: "call-3",
            state: "output-available",
            input: {},
            output: { ok: false, code: "forbidden", error: "No." },
          },
        ]),
      ]),
    ).toEqual([]);
  });

  it("walks into only the workspaces the live turn created, not the loaded history", () => {
    const messages = [
      message([
        {
          type: "tool-workspace_create",
          toolCallId: "call-1",
          state: "output-available",
          input: {},
          output: { workspace: { id: "ws-old", name: "Earlier project" } },
        },
        {
          type: "tool-workspace_create",
          toolCallId: "call-2",
          state: "output-available",
          input: {},
          output: { workspace: { id: "ws-new", name: "Billing revamp" } },
        },
      ]),
    ];

    expect(workspacesToEnter(messages, new Set(["ws-old"]))).toEqual([
      { id: "ws-new", name: "Billing revamp" },
    ]);
  });

  it("leaves a dashboard reload on the dashboard when every create is history", () => {
    const messages = [
      message([
        {
          type: "tool-workspace_create",
          toolCallId: "call-1",
          state: "output-available",
          input: {},
          output: { workspace: { id: "ws-old", name: "Earlier project" } },
        },
      ]),
    ];

    expect(workspacesToEnter(messages, new Set(["ws-old"]))).toEqual([]);
  });

  it("reads a dynamic tool's name from its toolName field", () => {
    expect(
      createdWorkspacesOf([
        message([
          {
            type: "dynamic-tool",
            toolName: "workspace_create",
            toolCallId: "call-1",
            state: "output-available",
            input: {},
            output: { workspace: { id: "ws-new", name: "Billing revamp" } },
          },
        ]),
      ]),
    ).toEqual([{ id: "ws-new", name: "Billing revamp" }]);
  });
});
