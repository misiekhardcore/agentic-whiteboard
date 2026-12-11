import { describe, expect, it } from "vitest";

import { chatMessageIntent, threadTitleFromMessage } from "./chat";

describe("chatMessageIntent", () => {
  it("appends when the sent text is not a stored prompt", () => {
    expect(
      chatMessageIntent({ text: "Plan the schema", target: null, isNewest: true, runStatus: null }),
    ).toBe("append");
  });

  it("retries the newest prompt that failed when its text did not change", () => {
    expect(
      chatMessageIntent({
        text: "  Plan the schema \n",
        target: { text: "Plan the schema" },
        isNewest: true,
        runStatus: "failed",
      }),
    ).toBe("retry");
  });

  it("rewinds when an earlier prompt is sent again", () => {
    expect(
      chatMessageIntent({
        text: "Plan the schema",
        target: { text: "Plan the schema" },
        isNewest: false,
        runStatus: "failed",
      }),
    ).toBe("rewind");
  });

  it("rewinds when a successful newest prompt is sent again", () => {
    expect(
      chatMessageIntent({
        text: "Plan the schema",
        target: { text: "Plan the schema" },
        isNewest: true,
        runStatus: "idle",
      }),
    ).toBe("rewind");
  });

  it("rewinds when the text changed, even on a failed newest prompt", () => {
    expect(
      chatMessageIntent({
        text: "Plan the cache",
        target: { text: "Plan the schema" },
        isNewest: true,
        runStatus: "failed",
      }),
    ).toBe("rewind");
  });
});

describe("threadTitleFromMessage", () => {
  it("names a branch from the first line of the message it copied", () => {
    expect(threadTitleFromMessage("Plan the invoicing schema\nfor the launch")).toBe(
      "Plan the invoicing schema",
    );
  });
});
