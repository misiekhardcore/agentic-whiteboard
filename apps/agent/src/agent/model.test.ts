import { ChatGroq } from "@langchain/groq";
import { ChatOpenAI } from "@langchain/openai";
import { describe, expect, it } from "vitest";

import type { ModelEnvironment } from "./model";
import { modelFromEnvironment } from "./model";

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

function openAiModelOf(env: ModelEnvironment) {
  const model = modelFromEnvironment(env);
  if (!(model instanceof ChatOpenAI)) throw new Error("the agent did not build a ChatOpenAI");

  return model;
}

describe("choosing the model from the environment", () => {
  it("sends an OpenRouter key to OpenRouter, ahead of a Groq key", () => {
    const model = openAiModelOf({
      OPENROUTER_API_KEY: "sk-or-test",
      OPENROUTER_MODEL_NAME: "google/gemini-3-flash-preview",
      GROQ_API_KEY: "gsk-test",
      GROQ_MODEL_NAME: "llama-3.3-70b-versatile",
    });

    expect(model.clientConfig.baseURL).toBe(OPENROUTER_BASE_URL);
    expect(model.model).toBe("google/gemini-3-flash-preview");
  });

  it("needs both OpenRouter values, then falls back to Groq", () => {
    expect(modelFromEnvironment({ OPENROUTER_API_KEY: "sk-or-test" })).toBeNull();

    expect(
      modelFromEnvironment({ OPENROUTER_API_KEY: "sk-or-test", GROQ_API_KEY: "gsk-test" }),
    ).toBeInstanceOf(ChatGroq);
  });

  it("keeps the OpenAI-compatible endpoint when no provider key is set", () => {
    const model = openAiModelOf({
      AGENT_MODEL_API_KEY: "sk-test",
      AGENT_MODEL_NAME: "gpt-4o-mini",
      AGENT_MODEL_BASE_URL: "https://example.test/v1",
    });

    expect(model.clientConfig.baseURL).toBe("https://example.test/v1");
    expect(model.model).toBe("gpt-4o-mini");
  });
});
