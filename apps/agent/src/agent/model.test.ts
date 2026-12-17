import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatGroq } from "@langchain/groq";
import { ChatOpenRouter } from "@langchain/openrouter";
import type { Environment } from "@v2/config/env/read";
import { describe, expect, it } from "vitest";

import { modelFromEnvironment } from "./model";
import { titleModelFromEnvironment } from "./title";

function maxRetriesOf(model: BaseChatModel): number | undefined {
  return (model.caller as unknown as { maxRetries?: number }).maxRetries;
}

const providerEnvironments: { label: string; env: Environment }[] = [
  {
    label: "openrouter",
    env: {
      CHAT_AI_PROVIDER: "openrouter",
      CHAT_AI_MODEL: "model-1",
      OPENROUTER_API_KEY: "key",
      OPENROUTER_BASE_URL: "https://openrouter.test",
    },
  },
  {
    label: "openai",
    env: {
      CHAT_AI_PROVIDER: "openai",
      CHAT_AI_MODEL: "model-1",
      OPENAI_API_KEY: "key",
      OPENAI_BASE_URL: "https://openai.test",
    },
  },
  {
    label: "groq",
    env: {
      CHAT_AI_PROVIDER: "groq",
      CHAT_AI_MODEL: "model-1",
      GROQ_API_KEY: "key",
      GROQ_BASE_URL: "https://groq.test",
    },
  },
  {
    label: "gemini",
    env: {
      CHAT_AI_PROVIDER: "gemini",
      CHAT_AI_MODEL: "model-1",
      GEMINI_API_KEY: "key",
      GEMINI_BASE_URL: "https://gemini.test",
    },
  },
];

function titleEnvironment(env: Environment): Environment {
  const credentials = Object.fromEntries(
    Object.entries(env).filter(([key]) => key !== "CHAT_AI_PROVIDER" && key !== "CHAT_AI_MODEL"),
  );
  return {
    ...credentials,
    TITLE_AI_PROVIDER: env.CHAT_AI_PROVIDER,
    TITLE_AI_MODEL: env.CHAT_AI_MODEL,
  };
}

describe("choosing the chat model from the environment", () => {
  it("uses the selected provider, its base url and the use case model", () => {
    const model = modelFromEnvironment({
      CHAT_AI_PROVIDER: "openrouter",
      CHAT_AI_MODEL: "google/gemini-3-flash-preview",
      OPENROUTER_API_KEY: "sk-or-test",
      OPENROUTER_BASE_URL: "https://openrouter.ai/api/v1",
    });

    if (!(model instanceof ChatOpenRouter)) {
      throw new Error("the agent did not build a ChatOpenRouter");
    }

    expect(model.baseURL).toBe("https://openrouter.ai/api/v1");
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

  it("turns off model-client retries on every chat provider", () => {
    for (const { label, env } of providerEnvironments) {
      const model = modelFromEnvironment(env);
      if (model === null) throw new Error(`no model for ${label}`);

      expect(maxRetriesOf(model), label).toBe(0);
    }
  });

  it("forwards the title model's retry choice to every provider", () => {
    for (const { label, env } of providerEnvironments) {
      const model = titleModelFromEnvironment(titleEnvironment(env));
      if (model === null) throw new Error(`no title model for ${label}`);

      expect(maxRetriesOf(model), label).toBe(0);
    }
  });
});
