import type { UIMessage } from "ai";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChatMessage } from "./ChatMessage";

type RowProps = {
  copyValue?: string;
  isReading?: boolean;
  onCopy?: (value: string) => void | Promise<void>;
  onReadAloud?: () => void | Promise<void>;
};

type PlanProps = {
  title: string;
  steps: readonly { title: string; status: string }[];
  streaming?: boolean;
  labels?: { progress?: string };
};

const rows = vi.hoisted((): { props: RowProps }[] => []);
const plans = vi.hoisted((): { props: PlanProps }[] => []);

vi.mock("@konopskidev/ui/components/ai/message-actions", () => ({
  MessageActions: (props: RowProps) => {
    rows.length = 0;
    rows.push({ props });
    return null;
  },
}));

vi.mock("@konopskidev/ui/components/ai/plan", () => ({
  Plan: (props: PlanProps) => {
    plans.length = 0;
    plans.push({ props });
    return null;
  },
}));

const user = {
  id: "user-1",
  role: "user",
  parts: [{ type: "text", text: "Hi" }],
} satisfies UIMessage;

const assistant = {
  id: "assistant-1",
  role: "assistant",
  parts: [
    { type: "reasoning", text: "Thinking" },
    { type: "text", text: "Hello" },
  ],
} satisfies UIMessage;

function markupOf(message: UIMessage): string {
  return renderToStaticMarkup(<ChatMessage message={message} />);
}

function slotsOf(markup: string): string[] {
  return [...markup.matchAll(/data-slot="([^"]+)"/g)].map((match) => match[1] ?? "");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a chat message", () => {
  it("wraps the message in its group, as the message docs compose it", () => {
    const slots = slotsOf(markupOf(user));

    expect(slots[0]).toBe("message-group");
    expect(slots[1]).toBe("message");
    expect(slots.filter((slot) => slot === "message-group")).toHaveLength(1);
  });

  it("keeps the group out of the message content", () => {
    const markup = markupOf(user);
    const content = markup.indexOf('data-slot="message-content"');

    expect(markup.indexOf('data-slot="message-group"')).toBeLessThan(content);
    expect(markup.slice(content)).not.toContain('data-slot="message-group"');
  });

  it("puts the assistant parts straight into the message content", () => {
    const markup = markupOf(assistant);
    const slots = slotsOf(markup);

    expect(slots.slice(0, 3)).toEqual(["message-group", "message", "message-content"]);
    expect(slots.indexOf("reasoning")).toBeLessThan(slots.indexOf("response"));
    expect(markup.slice(markup.indexOf('data-slot="message-content"'))).not.toContain(
      'data-slot="message-group"',
    );
  });

  it("puts the prompt in a bubble that names the side it sits on", () => {
    const markup = markupOf(user);
    const slots = slotsOf(markup);

    expect(slots.slice(0, 5)).toEqual([
      "message-group",
      "message",
      "message-content",
      "bubble",
      "bubble-content",
    ]);
    expect(markup).toMatch(/data-slot="bubble"[^>]*data-align="end"/);
  });

  it("hands the message actions a read handler for replies and prompts when reading is supported", () => {
    renderToStaticMarkup(
      <ChatMessage message={assistant} onRetry={() => undefined} onRead={() => undefined} />,
    );
    expect(rows.at(-1)?.props.onReadAloud).toBeTypeOf("function");

    renderToStaticMarkup(
      <ChatMessage message={user} onBranch={() => undefined} onRead={() => undefined} />,
    );
    expect(rows.at(-1)?.props.onReadAloud).toBeTypeOf("function");

    renderToStaticMarkup(<ChatMessage message={assistant} onRetry={() => undefined} />);
    expect(rows.at(-1)?.props.onReadAloud).toBeUndefined();
  });

  it("reads the message, and stops it instead while that message speaks", () => {
    const read = vi.fn();
    const stop = vi.fn();

    renderToStaticMarkup(
      <ChatMessage message={assistant} onRetry={() => undefined} onRead={read} onStop={stop} />,
    );
    expect(rows.at(-1)?.props.isReading).toBe(false);
    void rows.at(-1)?.props.onReadAloud?.();
    expect(read).toHaveBeenCalledWith(assistant);
    expect(stop).not.toHaveBeenCalled();

    renderToStaticMarkup(
      <ChatMessage
        message={assistant}
        onRetry={() => undefined}
        onRead={read}
        onStop={stop}
        speaking
      />,
    );
    expect(rows.at(-1)?.props.isReading).toBe(true);
    void rows.at(-1)?.props.onReadAloud?.();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("copies the message text when the row asks for a copy", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    renderToStaticMarkup(<ChatMessage message={assistant} onRetry={() => undefined} />);

    const row = rows.at(-1)?.props;
    expect(row?.copyValue).toBe("Hello");

    await row?.onCopy?.(row.copyValue ?? "");

    expect(writeText).toHaveBeenCalledWith("Hello");
  });

  it("passes the newest plan to the library component, streaming only while the turn runs", () => {
    const firstPlan = {
      title: "Old plan",
      steps: [{ title: "Read", status: "done" }],
    };
    const newestPlan = {
      title: "Billing plan",
      steps: [
        { title: "Read", status: "done" },
        { title: "Write", status: "running" },
      ],
    };
    const planned = {
      id: "assistant-plan",
      role: "assistant",
      parts: [
        {
          type: "tool-update_plan",
          toolCallId: "plan-1",
          state: "output-available",
          input: firstPlan,
          output: { ok: true, plan: firstPlan },
        },
        {
          type: "tool-update_plan",
          toolCallId: "plan-2",
          state: "output-available",
          input: newestPlan,
          output: { ok: true, plan: newestPlan },
        },
        { type: "text", text: "Working." },
      ],
    } satisfies UIMessage;

    expect(markupOf(planned)).not.toContain("update_plan");
    renderToStaticMarkup(<ChatMessage message={planned} streaming />);
    expect(plans.at(-1)?.props).toMatchObject({
      title: "Billing plan",
      steps: newestPlan.steps,
      streaming: true,
      labels: { progress: "{done} of {total} done" },
    });

    renderToStaticMarkup(<ChatMessage message={planned} />);
    expect(plans.at(-1)?.props).toMatchObject({
      title: "Billing plan",
      steps: newestPlan.steps,
      streaming: false,
    });

    plans.length = 0;
    renderToStaticMarkup(<ChatMessage message={assistant} />);
    expect(plans).toEqual([]);
  });
});
