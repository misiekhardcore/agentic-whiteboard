import { AIMessage, HumanMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";

import { failureOf, usageOf } from "./model-usage";

describe("reading token usage from a reply", () => {
  it("reads normalized usage metadata with cached tokens", () => {
    const message = new AIMessage({
      content: "Hello.",
      usage_metadata: {
        input_tokens: 12,
        output_tokens: 5,
        total_tokens: 17,
        input_token_details: { cache_read: 3 },
      },
    });

    expect(usageOf(message)).toEqual({ inputTokens: 12, outputTokens: 5, cachedTokens: 3 });
  });

  const reported = [
    {
      label: "OpenAI usage",
      metadata: { usage: { prompt_tokens: 10, completion_tokens: 4 } },
      cachedTokens: 0,
    },
    {
      label: "OpenAI cached tokens",
      metadata: {
        usage: {
          prompt_tokens: 10,
          completion_tokens: 4,
          prompt_tokens_details: { cached_tokens: 2 },
        },
      },
      cachedTokens: 2,
    },
    {
      label: "Anthropic usage",
      metadata: { usage: { input_tokens: 10, output_tokens: 4, cache_read_input_tokens: 3 } },
      cachedTokens: 3,
    },
    {
      label: "tokenUsage",
      metadata: { tokenUsage: { prompt_tokens: 10, completion_tokens: 4 } },
      cachedTokens: 0,
    },
    {
      label: "camel case tokenUsage",
      metadata: { tokenUsage: { inputTokens: 10, outputTokens: 4 } },
      cachedTokens: 0,
    },
  ];

  for (const one of reported) {
    it(`reads ${one.label} from response metadata`, () => {
      const message = new HumanMessage({ content: "hi", response_metadata: one.metadata });

      expect(usageOf(message)).toEqual({
        inputTokens: 10,
        outputTokens: 4,
        cachedTokens: one.cachedTokens,
      });
    });
  }
});

describe("classifying a failed model call", () => {
  it("maps 401 and 429 anywhere in the error chain", () => {
    expect(failureOf(Object.assign(new Error("no"), { status: 401 }))).toEqual({
      status: "auth_error",
      reason: "model-unauthorized",
    });
    expect(failureOf(Object.assign(new Error("slow"), { cause: { statusCode: 429 } }))).toEqual({
      status: "rate_limited",
      reason: "model-rate-limited",
    });
    expect(failureOf(new Error("other"))).toBeNull();
  });
});
