import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ChatMessage } from "./ChatMessage";

const assistant = {
  id: "assistant-elements",
  role: "assistant",
  parts: [
    {
      type: "reasoning",
      id: "reasoning-1",
      text: "I need to check the forecast before answering.",
      state: "done",
    },
    {
      type: "text",
      text: "The forecast is **clear** and warm.\n\n```ts\nconst temperature = 21;\n```",
      state: "done",
    },
    {
      type: "tool-getWeather",
      toolCallId: "call-1",
      state: "output-available",
      input: { location: "Kraków" },
      output: { temperatureC: 21, summary: "Clear" },
    },
  ],
};

function markup(): string {
  return renderToStaticMarkup(<ChatMessage message={assistant as never} />);
}

const approval = {
  runId: "run-1",
  toolCallId: "call_approval",
  capability: "workspace.archive",
  input: { workspaceId: "ws-1" },
  description: "Archive a workspace; its document becomes read-only.",
  unavailableReason: null,
};

const pendingApproval = {
  id: "assistant-approval",
  role: "assistant",
  parts: [
    {
      type: "tool-workspace.archive",
      toolCallId: "call_approval",
      state: "approval-requested",
      input: { workspaceId: "ws-1" },
      approval: { id: "call_approval", descriptor: approval.description },
    },
  ],
};

function approvalMarkup(unavailableReason: string | null): string {
  return renderToStaticMarkup(
    <ChatMessage
      message={pendingApproval as never}
      approvals={[{ ...approval, unavailableReason }]}
      onDecide={() => {}}
    />,
  );
}

describe("a chat message rendered with the AI Elements components", () => {
  it("renders reasoning, the streamed response and the tool row", () => {
    const html = markup();

    expect(html).toContain('data-slot="reasoning"');
    expect(html).toContain('data-slot="response"');
    expect(html).toContain('data-slot="tool"');
    expect(html).toContain("Thought");
  });

  it("renders the response markdown with the house strong and code block", () => {
    const html = markup();

    expect(html).toContain("<strong>clear</strong>");
    expect(html).toContain('data-slot="code-block"');
    expect(html).toContain("const temperature = 21;");
  });

  it("renders the approval inside the tool call with approve and reject actions", () => {
    const html = approvalMarkup(null);

    expect(html).toContain('data-state="approval-requested"');
    expect(html).toContain("Archive a workspace; its document becomes read-only.");
    expect(html).toContain("Approve");
    expect(html).toContain("Reject");
  });

  it("renders an approval the person cannot answer read-only, with the reason", () => {
    const html = approvalMarkup("You no longer have access to this workspace.");

    expect(html).toContain("You no longer have access to this workspace.");
    expect(html).not.toContain("Approve");
    expect(html).not.toContain("Reject");
  });

  it("renders source-url parts as the sources list", () => {
    const withSources = {
      id: "assistant-sources",
      role: "assistant",
      parts: [
        { type: "text", text: "The forecast is clear.", state: "done" },
        {
          type: "source-url",
          sourceId: "src-1",
          url: "https://example.com/forecast",
          title: "Forecast",
        },
      ],
    };
    const html = renderToStaticMarkup(<ChatMessage message={withSources as never} />);

    expect(html).toContain('data-slot="sources"');
    expect(html).toContain("Used 1 sources");
    expect(html).toContain("https://example.com/forecast");
  });

  it("marks the fork point with a checkpoint", () => {
    const html = renderToStaticMarkup(<ChatMessage message={assistant as never} forkPoint />);

    expect(html).toContain('data-slot="checkpoint"');
    expect(html).toContain("This is where the chat branched.");
  });

  it("names the tool call in the transcript", () => {
    const html = markup();

    expect(html).toContain("getWeather");
    expect(html).toContain('data-state="output-available"');
  });
});
