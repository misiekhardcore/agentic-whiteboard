import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";

import { planOfMessage } from "./planOfMessage";

const first = {
  title: "First plan",
  steps: [{ title: "Read", status: "done" as const }],
};

const newest = {
  title: "Newest plan",
  steps: [
    { title: "Read", status: "done" as const },
    { title: "Write", status: "running" as const },
  ],
};

function assistant(parts: UIMessage["parts"]): UIMessage {
  return { id: "assistant-1", role: "assistant", parts };
}

describe("the plan of a chat message", () => {
  it("returns the newest plan when several arrive for one message", () => {
    const message = assistant([
      { type: "data-plan", data: first },
      { type: "text", text: "Working." },
      { type: "data-plan", data: newest },
    ]);

    expect(planOfMessage(message)).toEqual(newest);
  });

  it("returns the stored plan carried by a message", () => {
    expect(planOfMessage(assistant([{ type: "data-plan", data: newest }]))).toEqual(newest);
  });

  it("returns null when the message has no valid plan", () => {
    expect(planOfMessage(assistant([{ type: "text", text: "Hello" }]))).toBeNull();
    expect(
      planOfMessage(assistant([{ type: "data-plan", data: { title: "Bad", steps: [] } }])),
    ).toBeNull();
  });
});
