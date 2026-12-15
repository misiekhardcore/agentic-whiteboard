import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatGroq } from "@langchain/groq";
import { ChatOpenAI } from "@langchain/openai";
import { describe, expect, it } from "vitest";

import type { ModelEnvironment } from "./model";
import { modelFromEnvironment } from "./model";

function openAiModelOf(env: ModelEnvironment) {
  const model = modelFromEnvironment(env);
  if (!(model instanceof ChatOpenAI)) throw new Error("the agent did not build a ChatOpenAI");

  return model;
}

describe("choosing the chat model from the environment", () => {
  it("uses the selected provider, its base url and the use case model", () => {
    const model = openAiModelOf({
      CHAT_AI_PROVIDER: "openrouter",
      CHAT_AI_MODEL: "google/gemini-3-flash-preview",
      OPENROUTER_API_KEY: "sk-or-test",
      OPENROUTER_BASE_URL: "https://openrouter.ai/api/v1",
    });

    expect(model.clientConfig.baseURL).toBe("https://openrouter.ai/api/v1");
    expect(model.model).toBe("google/gemini-3-flash-preview");
  });

  it("sends groq through the groq client with its configured url", () => {
    const model = modelFromEnvironment({
      CHAT_AI_PROVIDER: "groq",
      CHAT_AI_MODEL: "llama-3.3-70b-versatile",
      GROQ_API_KEY: "gsk-test",
      GROQ_BASE_URL: "https://api.groq.com",
    });

    expect(model).toBeInstanceOf(ChatGroq);
  });

  it("sends gemini through the google client", () => {
    const model = modelFromEnvironment({
      CHAT_AI_PROVIDER: "gemini",
      CHAT_AI_MODEL: "gemini-2.5-flash",
      GEMINI_API_KEY: "test-key",
      GEMINI_BASE_URL: "https://generativelanguage.googleapis.com",
    });

    expect(model).toBeInstanceOf(ChatGoogleGenerativeAI);
  });

  it("has no model until both the provider and model are set", () => {
    expect(modelFromEnvironment({})).toBeNull();
    expect(() => modelFromEnvironment({ CHAT_AI_PROVIDER: "openrouter" })).toThrow("CHAT_AI_MODEL");
    expect(() => modelFromEnvironment({ CHAT_AI_MODEL: "m" })).toThrow("CHAT_AI_PROVIDER");
  });

  it("refuses a provider without its key and url", () => {
    expect(() =>
      modelFromEnvironment({ CHAT_AI_PROVIDER: "openai", CHAT_AI_MODEL: "gpt-4o-mini" }),
    ).toThrow("OPENAI_API_KEY");
    expect(() =>
      modelFromEnvironment({
        CHAT_AI_PROVIDER: "openai",
        CHAT_AI_MODEL: "gpt-4o-mini",
        OPENAI_API_KEY: "sk-test",
      }),
    ).toThrow("OPENAI_BASE_URL");
  });

  it("refuses an unknown provider", () => {
    expect(() => modelFromEnvironment({ CHAT_AI_PROVIDER: "none", CHAT_AI_MODEL: "m" })).toThrow(
      "CHAT_AI_PROVIDER",
    );
  });
});
