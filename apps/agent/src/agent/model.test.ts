import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatGroq } from "@langchain/groq";
import { ChatOpenAI } from "@langchain/openai";
import { ChatOpenRouter } from "@langchain/openrouter";
import type { Environment } from "@v2/config/env/read";
import { MODEL_PROVIDERS } from "@v2/contracts";
import { seal } from "@v2/secrets";
import { describe, expect, it } from "vitest";

import { KEK, KEK_BASE64, aSecret, memorySecrets } from "../test-support/memory-secrets";

import { ModelKeyUnreadableError, chatModelForOrganization, modelFromEnvironment } from "./model";
import { titleModelForOrganization, titleModelFromEnvironment } from "./title";

function maxRetriesOf(model: BaseChatModel): number | undefined {
  const caller: unknown = model.caller;
  return (caller as { maxRetries?: number }).maxRetries;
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

describe("choosing a model from an organization secret", () => {
  it("uses the organization's chat secret before the deployment environment", async () => {
    const secrets = memorySecrets([aSecret()]);

    const model = await chatModelForOrganization({
      organizationId: "org-1",
      secrets: secrets.store,
      env: {
        MODEL_KEY_KEK: KEK_BASE64,
        CHAT_AI_PROVIDER: "openai",
        CHAT_AI_MODEL: "deployment-model",
        OPENAI_API_KEY: "deployment-key",
        OPENAI_BASE_URL: "https://deployment.example/v1",
      },
    });

    if (!(model instanceof ChatOpenRouter)) {
      throw new Error("the agent did not build a ChatOpenRouter from the stored secret");
    }

    expect(model.baseURL).toBe("https://org.example/v1");
    expect(model.model).toBe("org-model");
  });

  it("falls back to the deployment environment when the organization has no secret", async () => {
    const secrets = memorySecrets([]);

    const model = await chatModelForOrganization({
      organizationId: "org-1",
      secrets: secrets.store,
      env: {
        CHAT_AI_PROVIDER: "openrouter",
        CHAT_AI_MODEL: "deployment-model",
        OPENROUTER_API_KEY: "deployment-key",
        OPENROUTER_BASE_URL: "https://deployment.example/v1",
      },
    });

    if (!(model instanceof ChatOpenRouter)) {
      throw new Error("the agent did not build a ChatOpenRouter from the environment");
    }

    expect(model.baseURL).toBe("https://deployment.example/v1");
    expect(model.model).toBe("deployment-model");
  });

  it("refuses a stored key that cannot be opened with the deployment master key", async () => {
    const secrets = memorySecrets([
      aSecret({
        keyCiphertext: seal("org-secret-key", { kek: KEK, organizationId: "another-org" }),
      }),
    ]);

    await expect(
      chatModelForOrganization({
        organizationId: "org-1",
        secrets: secrets.store,
        env: {
          MODEL_KEY_KEK: KEK_BASE64,
          CHAT_AI_PROVIDER: "openai",
          CHAT_AI_MODEL: "deployment-model",
          OPENAI_API_KEY: "deployment-key",
          OPENAI_BASE_URL: "https://deployment.example/v1",
        },
      }),
    ).rejects.toMatchObject({ code: "model-key-unreadable" });
  });

  it("refuses a stored secret without a base URL", async () => {
    const secrets = memorySecrets([aSecret({ baseUrl: null })]);

    await expect(
      chatModelForOrganization({
        organizationId: "org-1",
        secrets: secrets.store,
        env: {
          MODEL_KEY_KEK: KEK_BASE64,
          CHAT_AI_PROVIDER: "openai",
          CHAT_AI_MODEL: "deployment-model",
          OPENAI_API_KEY: "deployment-key",
          OPENAI_BASE_URL: "https://deployment.example/v1",
        },
      }),
    ).rejects.toMatchObject({ code: "model-base-url-missing" });
  });

  it("refuses a stored key when the deployment has no master key", async () => {
    const secrets = memorySecrets([aSecret()]);

    await expect(
      chatModelForOrganization({
        organizationId: "org-1",
        secrets: secrets.store,
        env: {
          CHAT_AI_PROVIDER: "openai",
          CHAT_AI_MODEL: "deployment-model",
          OPENAI_API_KEY: "deployment-key",
          OPENAI_BASE_URL: "https://deployment.example/v1",
        },
      }),
    ).rejects.toBeInstanceOf(ModelKeyUnreadableError);
  });

  it("uses the organization's title secret before the deployment title environment", async () => {
    const secrets = memorySecrets([
      aSecret({
        useCase: "title",
        baseUrl: "https://title.example/v1",
        modelName: "title-model",
      }),
    ]);

    const model = await titleModelForOrganization({
      organizationId: "org-1",
      secrets: secrets.store,
      env: {
        MODEL_KEY_KEK: KEK_BASE64,
        TITLE_AI_PROVIDER: "openai",
        TITLE_AI_MODEL: "deployment-title",
        OPENAI_API_KEY: "deployment-key",
        OPENAI_BASE_URL: "https://deployment.example/v1",
      },
    });

    if (!(model instanceof ChatOpenRouter)) {
      throw new Error("the agent did not build a ChatOpenRouter from the stored title secret");
    }

    expect(model.baseURL).toBe("https://title.example/v1");
    expect(model.model).toBe("title-model");
  });

  it("falls back to the organization's chat secret when it has no title secret or title environment", async () => {
    const secrets = memorySecrets([aSecret()]);

    const model = await titleModelForOrganization({
      organizationId: "org-1",
      secrets: secrets.store,
      env: { MODEL_KEY_KEK: KEK_BASE64 },
    });

    if (!(model instanceof ChatOpenRouter)) {
      throw new Error("the agent did not fall back to the organization's chat model");
    }

    expect(model.baseURL).toBe("https://org.example/v1");
    expect(model.model).toBe("org-model");
  });
});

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

  it("builds a chat client for every provider the contracts list", () => {
    const expected = {
      openai: ChatOpenAI,
      openrouter: ChatOpenRouter,
      groq: ChatGroq,
      gemini: ChatGoogleGenerativeAI,
    };

    for (const provider of MODEL_PROVIDERS) {
      const model = modelFromEnvironment({
        CHAT_AI_PROVIDER: provider,
        CHAT_AI_MODEL: "model-1",
        [`${provider.toUpperCase()}_API_KEY`]: "key",
        [`${provider.toUpperCase()}_BASE_URL`]: "https://provider.test",
      });
      expect(model, provider).toBeInstanceOf(expected[provider]);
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
