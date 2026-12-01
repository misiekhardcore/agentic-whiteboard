import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";

import { actionTextOf, answerShowsContent } from "./agent-transcript";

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

describe("the text a message's actions work on", () => {
  it("joins the answer's text parts", () => {
    expect(
      actionTextOf(
        message("assistant", [
          { type: "text", text: "NIGHTJAR-2574" },
          { type: "text", text: " is the codename." },
        ]),
      ),
    ).toBe("NIGHTJAR-2574 is the codename.");
  });

  it("leaves out the thinking and the tool calls", () => {
    expect(actionTextOf(ANSWER)).toBe("NIGHTJAR-2574");
    expect(
      actionTextOf(
        message("assistant", [
          { type: "reasoning", text: "Find the codename.", state: "done" },
          {
            type: "dynamic-tool",
            toolName: "doc.read",
            toolCallId: "call-1",
            state: "output-available",
            input: {},
            output: { text: "NIGHTJAR-2574" },
          },
        ]),
      ),
    ).toBe("");
  });

  it("offers nothing for a message with no text", () => {
    expect(actionTextOf(STEP)).toBe("");
    expect(actionTextOf(message("assistant", [{ type: "text", text: "  \n" }]))).toBe("");
  });
});
