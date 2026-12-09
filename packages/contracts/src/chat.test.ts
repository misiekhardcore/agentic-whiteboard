import { describe, expect, it } from "vitest";

import { CHAT_TITLE_MAX, DEFAULT_CHAT_TITLE, threadTitleFromMessage } from "./chat";

describe("the title a new chat takes from its first message", () => {
  it("uses the first line, collapsed to one run of spaces", () => {
    expect(threadTitleFromMessage("  Plan   the launch\nand then the schema  ")).toBe(
      "Plan the launch",
    );
  });

  it("keeps the default title when the message has no words", () => {
    expect(threadTitleFromMessage("   \n  ")).toBe(DEFAULT_CHAT_TITLE);
  });

  it("cuts a long message to the title limit", () => {
    const title = threadTitleFromMessage("a".repeat(CHAT_TITLE_MAX + 20));

    expect(title).toHaveLength(CHAT_TITLE_MAX);
    expect(title.endsWith("…")).toBe(true);
  });
});
