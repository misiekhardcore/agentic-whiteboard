import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";

import { answerShowsContent } from "./agent-transcript";

function message(role: UIMessage["role"], parts: UIMessage["parts"]): UIMessage {
  return { id: `${role}-${parts.length}`, role, parts };
}

const ASK = message("user", [{ type: "text", text: "Which codename is in the document?" }]);
const STEP = message("assistant", [{ type: "step-start" }]);
const ANSWER = message("assistant", [{ type: "text", text: "NIGHTJAR-2574" }]);

describe("the wait for an answer", () => {
  it("survives the message the person just sent", () => {
    expect(answerShowsContent([ASK])).toBe(false);
    expect(answerShowsContent([ASK, STEP])).toBe(false);
  });

  it("ends once the answer shows something", () => {
    expect(answerShowsContent([ASK, ANSWER])).toBe(true);
  });

  it("waits in an empty conversation", () => {
    expect(answerShowsContent([])).toBe(false);
  });
});
