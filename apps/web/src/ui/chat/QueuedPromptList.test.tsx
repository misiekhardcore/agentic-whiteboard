import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { QueuedPromptList } from "./QueuedPromptList";

import type { ChatQueueItem } from "@/src/ui/agent/chat-client";

function item(id: string, text: string, position: number): ChatQueueItem {
  return {
    id,
    threadId: "thread-1",
    text,
    position,
    createdAt: "2026-12-18T10:00:00.000Z",
  };
}

const items = [
  item("q-1", "First prompt", 0),
  item("q-2", "Second prompt", 1),
  item("q-3", "Third prompt", 2),
  item("q-4", "Fourth prompt", 3),
  item("q-5", "Fifth prompt", 4),
  item("q-6", "Sixth prompt", 5),
];

const handlers = {
  onToggleExpanded: () => undefined,
  onResume: () => undefined,
  onReorder: () => undefined,
  onEdit: () => undefined,
  onRemove: () => undefined,
  onSendNow: () => undefined,
};

function textOf(markup: string): string {
  return markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}

describe("QueuedPromptList", () => {
  it("shows the count, the next two prompts when collapsed and Resume when paused", () => {
    const markup = renderToStaticMarkup(
      <QueuedPromptList items={items} paused expanded={false} {...handlers} />,
    );
    const text = textOf(markup);

    expect(text).toContain("Queued prompts · 6");
    expect(text).toContain("First prompt");
    expect(text).toContain("Second prompt");
    expect(text).not.toContain("Third prompt");
    expect(text).toContain("Resume");
    expect(text).toContain("Expand");
    expect((markup.match(/data-testid="queued-prompt"/g) ?? []).length).toBe(2);
    expect(markup).toContain('aria-label="Reorder queued prompt"');
    expect(markup).toContain('aria-label="Queued prompt actions"');
  });

  it("shows five prompts in a scrolling region when expanded and hides Resume when running", () => {
    const markup = renderToStaticMarkup(
      <QueuedPromptList items={items} paused={false} expanded {...handlers} />,
    );
    const text = textOf(markup);

    expect(text).toContain("Fifth prompt");
    expect(text).not.toContain("Sixth prompt");
    expect(text).not.toContain("Resume");
    expect(text).toContain("Collapse");
    expect(markup).toContain("overflow-y-auto");
    expect((markup.match(/data-testid="queued-prompt"/g) ?? []).length).toBe(5);
  });

  it("renders nothing for an empty queue", () => {
    expect(
      renderToStaticMarkup(
        <QueuedPromptList items={[]} paused={false} expanded={false} {...handlers} />,
      ),
    ).toBe("");
  });
});
