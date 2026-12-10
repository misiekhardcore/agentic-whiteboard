import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ChatMessage } from "./ChatMessage";

const user = {
  id: "user-1",
  role: "user",
  parts: [{ type: "text", text: "Hi" }],
};

function groupClassOf(message: unknown): string {
  const markup = renderToStaticMarkup(<ChatMessage message={message as never} />);
  const match = markup.match(/data-slot="message-group"[^>]*class="([^"]*)"/);

  return match?.[1] ?? "";
}

function bubbleClassOf(message: unknown): string {
  const markup = renderToStaticMarkup(<ChatMessage message={message as never} />);
  const match = markup.match(/data-slot="bubble"[^>]*class="([^"]*)"/);

  return match?.[1] ?? "";
}

describe("a chat message", () => {
  it("spans the column with its group, so the bubble's cap is a share of the column", () => {
    expect(groupClassOf(user).split(" ")).toContain("w-full");
  });

  it("sizes the user's bubble to its text up to a share of the column", () => {
    const classes = bubbleClassOf(user).split(" ");

    expect(classes).toContain("w-fit");
    expect(classes).toContain("max-w-[80%]");
  });
});
