import { AIMessage, HumanMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";

import { reasoningTextOf } from "./reasoning";

describe("the reasoning a provider sends", () => {
  it("reads the reasoning content an OpenAI-compatible provider puts in its metadata", () => {
    const message = new AIMessage({
      content: "",
      additional_kwargs: { reasoning_content: "Read the outline first." },
    });

    expect(reasoningTextOf(message)).toBe("Read the outline first.");
  });

  it("reads a reasoning content block", () => {
    const message = new AIMessage({
      content: [
        { type: "reasoning", reasoning: "The question is about the title." },
        { type: "text", text: "It is NIGHTJAR-2574." },
      ] as never,
    });

    expect(reasoningTextOf(message)).toBe("The question is about the title.");
  });

  it("is empty for a model that thinks without saying so", () => {
    expect(reasoningTextOf(new AIMessage("Hello."))).toBe("");
    expect(reasoningTextOf(new HumanMessage("Hello."))).toBe("");
  });
});
