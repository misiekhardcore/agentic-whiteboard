import type { UIMessage } from "ai";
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
} satisfies UIMessage;

function markup(): string {
  return renderToStaticMarkup(<ChatMessage message={assistant} />);
}

const description = "Archive a workspace; its document becomes read-only.";

function approvalMarkup(unavailableReason: string | null): string {
  const approval: { id: string; descriptor: string; unavailableReason?: string } = {
    id: "call_approval",
    descriptor: description,
  };
  if (unavailableReason !== null) approval.unavailableReason = unavailableReason;

  const message = {
    id: "assistant-approval",
    role: "assistant",
    parts: [
      {
        type: "tool-workspace_archive",
        toolCallId: "call_approval",
        state: "approval-requested",
        input: { workspaceId: "ws-1" },
        approval,
      },
    ],
  } satisfies UIMessage;

  return renderToStaticMarkup(<ChatMessage message={message} onDecide={() => {}} />);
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
    } satisfies UIMessage;
    const html = renderToStaticMarkup(<ChatMessage message={withSources} />);

    expect(html).toContain('data-slot="sources"');
    expect(html).toContain("Used 1 sources");
    expect(html).toContain("https://example.com/forecast");
  });

  it("marks the fork point with a checkpoint", () => {
    const html = renderToStaticMarkup(<ChatMessage message={assistant} forkPoint />);

    expect(html).toContain('data-slot="checkpoint"');
    expect(html).toContain("This is where the chat branched.");
  });

  it("names the tool call in the transcript", () => {
    const html = markup();

    expect(html).toContain("getWeather");
    expect(html).toContain('data-state="output-available"');
  });

  it("renders the plan trace at the top of the turn before its other parts", () => {
    const plan = {
      title: "Billing plan",
      steps: [
        { title: "Read the document", status: "done" as const },
        { title: "Update billing", status: "running" as const },
        { title: "Confirm", status: "pending" as const },
      ],
    };
    const planned = {
      id: "assistant-plan",
      role: "assistant",
      parts: [
        {
          type: "reasoning",
          text: "I need a plan.",
          state: "done",
        },
        {
          type: "tool-update_plan",
          toolCallId: "plan-1",
          state: "output-available",
          input: plan,
          output: { ok: true, plan },
        },
        { type: "text", text: "All done.", state: "done" },
      ],
    } satisfies UIMessage;
    const html = renderToStaticMarkup(<ChatMessage message={planned} />);

    expect(html).toContain('data-slot="plan"');
    expect(html).toContain("Billing plan");
    expect(html).toContain("1 of 3 done");
    expect(html).toContain("Read the document");
    expect(html).toContain("Update billing");
    expect(html).toContain("Confirm");
    expect(html).not.toContain("update_plan");
    expect(html.indexOf('data-slot="plan"')).toBeLessThan(html.indexOf('data-slot="reasoning"'));
  });
});
