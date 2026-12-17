import type { UIMessageChunk } from "ai";
import { describe, expect, it } from "vitest";

import { normalizeUiChunk } from "./ui-stream";

describe("the UI stream normalizer", () => {
  it("maps a wire tool name back to its capability name on every tool chunk", () => {
    expect(
      normalizeUiChunk({
        type: "tool-input-start",
        toolCallId: "call-1",
        toolName: "workspace_archive",
      }),
    ).toEqual({
      type: "tool-input-start",
      toolCallId: "call-1",
      toolName: "workspace.archive",
    });

    expect(
      normalizeUiChunk({
        type: "tool-input-delta",
        toolCallId: "call-1",
        inputTextDelta: '{"workspaceId":',
      }),
    ).toEqual({
      type: "tool-input-delta",
      toolCallId: "call-1",
      inputTextDelta: '{"workspaceId":',
    });

    expect(
      normalizeUiChunk({
        type: "tool-input-available",
        toolCallId: "call-1",
        toolName: "workspace_archive",
        input: { workspaceId: "ws-1" },
        dynamic: true,
      }),
    ).toEqual({
      type: "tool-input-available",
      toolCallId: "call-1",
      toolName: "workspace.archive",
      input: { workspaceId: "ws-1" },
      dynamic: true,
    });
  });

  it("parses a string tool output the adapter read from ToolMessage content", () => {
    const chunk: UIMessageChunk = {
      type: "tool-output-available",
      toolCallId: "call-1",
      output: '{"ok":true,"archived":true}',
    };

    expect(normalizeUiChunk(chunk)).toEqual({
      type: "tool-output-available",
      toolCallId: "call-1",
      output: { ok: true, archived: true },
    });
  });

  it("prefers the panel artifact over the model-facing tool output", () => {
    const artifact = {
      ok: true,
      output: { cards: [{ id: "card-1" }], records: [{ id: "row-1" }] },
    };

    expect(
      normalizeUiChunk(
        {
          type: "tool-output-available",
          toolCallId: "call-1",
          output: '{"cards":[{"id":"card-1"}]}',
        },
        new Map([["call-1", artifact]]),
      ),
    ).toEqual({
      type: "tool-output-available",
      toolCallId: "call-1",
      output: artifact,
    });
  });

  it("uses the human failure from the artifact for a failed tool", () => {
    const artifact = {
      ok: false,
      code: "unavailable",
      error: "The document service is not answering.",
    };

    expect(
      normalizeUiChunk(
        {
          type: "tool-output-error",
          toolCallId: "call-1",
          errorText: JSON.stringify(artifact),
        },
        new Map([["call-1", artifact]]),
      ),
    ).toEqual({
      type: "tool-output-error",
      toolCallId: "call-1",
      errorText: "The document service is not answering.",
    });
  });

  it("reads the failure text out of JSON content when there is no artifact", () => {
    expect(
      normalizeUiChunk({
        type: "tool-output-error",
        toolCallId: "call-1",
        errorText: JSON.stringify({
          ok: false,
          code: "unavailable",
          error: "The workspace is not available.",
        }),
      }),
    ).toEqual({
      type: "tool-output-error",
      toolCallId: "call-1",
      errorText: "The workspace is not available.",
    });
  });
});
