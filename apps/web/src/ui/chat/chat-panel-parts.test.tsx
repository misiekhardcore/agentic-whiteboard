import type { ChatThreadSummary } from "@v2/contracts";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { EXAMPLE_PROMPTS } from "./chat-context";
import { ChatHistoryList } from "./ChatHistoryList";
import { BranchOriginLink, ChatContextLine, ChatEmptyState, ExampleChips } from "./ChatPromptParts";

function thread(
  id: string,
  title: string,
  workspace: string | null,
  archivedAt: string | null = null,
): ChatThreadSummary {
  return {
    id,
    title,
    context: workspace === null ? null : { workspaceId: workspace, workspaceName: workspace },
    lastActivityAt: "2026-12-09T10:00:00.000Z",
    archivedAt,
    branchedFrom: null,
  };
}

function textOf(element: ReactElement): string {
  return renderToStaticMarkup(element)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
}

const threads = [
  thread("one", "Launch plan", "ws-1"),
  thread("two", "Board review", "ws-2"),
  thread("three", "No workspace chat", null),
  thread("four", "Old idea", null, "2026-12-01T10:00:00.000Z"),
];

describe("the chat panel parts", () => {
  it("lists every chat with its own context, so a surface never hides one", () => {
    const text = textOf(
      <ChatHistoryList
        threads={threads}
        selectedId="one"
        onOpen={() => undefined}
        onRestore={() => undefined}
        onDeleteArchived={() => undefined}
      />,
    );

    expect(text).toContain("Launch plan");
    expect(text).toContain("Board review");
    expect(text).toContain("No workspace chat");
    expect(text).toContain("Old idea");
    expect(text).toContain("Archived");
  });

  it("stacks the conversation list and its rows", () => {
    const markup = renderToStaticMarkup(
      <ChatHistoryList
        threads={threads}
        selectedId="one"
        onOpen={() => undefined}
        onRestore={() => undefined}
        onDeleteArchived={() => undefined}
      />,
    );

    expect(markup).toContain('class="stack"');
    expect(markup).toContain("stack-tight");
  });

  it("names the workspace in the composer only when the surface has one", () => {
    expect(
      textOf(<ChatContextLine context={{ workspaceId: "ws-1", workspaceName: "Launch plan" }} />),
    ).toContain("The agent will act on “Launch plan”.");
    expect(textOf(<ChatContextLine context={null} />)).toContain(
      "The agent will act on no workspace until you name one.",
    );
  });

  it("answers an empty surface with one actionable sentence, not an empty box", () => {
    const withWorkspace = textOf(
      <ChatEmptyState context={{ workspaceId: "ws-1", workspaceName: "Launch plan" }} />,
    );
    const without = textOf(<ChatEmptyState context={null} />);

    expect(withWorkspace).toContain(
      "Ask the agent about “Launch plan”, and it will read the document or change the canvas.",
    );
    expect(without).toContain(
      "Describe the work you want to start, and the agent will take it from there.",
    );
    expect(without).not.toContain("Nothing asked yet");
  });

  it("links a branch back to the message it copied through", () => {
    const markup = renderToStaticMarkup(<BranchOriginLink onOpen={() => undefined} />);

    expect(markup).toContain("<button");
    expect(markup).toContain("Branched from this message");
  });

  it("renders the dashboard example prompts as buttons", () => {
    const markup = renderToStaticMarkup(
      <ExampleChips prompts={EXAMPLE_PROMPTS} onPick={() => undefined} />,
    );

    for (const prompt of EXAMPLE_PROMPTS) {
      expect(markup).toContain(prompt);
    }
    expect((markup.match(/<button/g) ?? []).length).toBe(EXAMPLE_PROMPTS.length);
  });

  it("disables example prompts while dictation is listening", () => {
    const markup = renderToStaticMarkup(
      <ExampleChips prompts={EXAMPLE_PROMPTS} disabled onPick={() => undefined} />,
    );

    expect((markup.match(/disabled=""/g) ?? []).length).toBe(EXAMPLE_PROMPTS.length);
  });
});
