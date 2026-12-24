import type {
  BaseChatModel,
  BaseChatModelParams,
} from "@langchain/core/language_models/chat_models";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatGroq } from "@langchain/groq";
import type { ChatGroqInput } from "@langchain/groq";
import { ChatOpenAI } from "@langchain/openai";
import { ChatOpenRouter } from "@langchain/openrouter";
import { type Environment, envValue, required, requiredAll } from "@v2/config/env/read";
import { MODEL_PROVIDERS } from "@v2/contracts";
import type { ModelProvider } from "@v2/contracts";

const GROQ_REASONING_EFFORTS = ["low", "medium", "high"] as const satisfies readonly NonNullable<
  ChatGroqInput["reasoningEffort"]
>[];

export const PROVIDER_PREFIXES: Record<ModelProvider, string> = {
  openai: "OPENAI",
  openrouter: "OPENROUTER",
  groq: "GROQ",
  gemini: "GEMINI",
};

export type ProviderCredentials = {
  provider: ModelProvider;
  apiKey: string;
  baseUrl: string;
};

export function providerCredentials(
  env: Environment,
  provider: ModelProvider,
  selectedBy: string,
): ProviderCredentials {
  const prefix = PROVIDER_PREFIXES[provider];
  const apiKey = required(env, `${prefix}_API_KEY`, `"${selectedBy}" selects ${provider}.`);
  const baseUrl = required(env, `${prefix}_BASE_URL`, `"${selectedBy}" selects ${provider}.`);

  return { provider, apiKey, baseUrl };
}

export type ChatSelection = {
  provider: ModelProvider;
  model: string;
  useCase: "CHAT" | "TITLE";
};

export function chatSelectionFromEnvironment(
  env: Environment,
  useCase: "CHAT" | "TITLE",
): ChatSelection | null {
  const ModelProvider = `${useCase}_AI_PROVIDER`;
  const modelName = `${useCase}_AI_MODEL`;
  if (envValue(env, ModelProvider) === undefined && envValue(env, modelName) === undefined) {
    return null;
  }

  const selected = requiredAll(
    env,
    [ModelProvider, modelName] as const,
    (missing) =>
      `${missing.join(" and ")} ${missing.length === 1 ? "is" : "are"} required: set both ${ModelProvider} and ${modelName}.`,
  );

  const provider = MODEL_PROVIDERS.find((known) => known === selected[ModelProvider]);
  if (provider === undefined) {
    throw new Error(`${ModelProvider} must be one of ${MODEL_PROVIDERS.join(", ")}.`);
  }

  const model = selected[modelName];
  if (model === undefined) {
    throw new Error(`${modelName} is required.`);
  }

  return { provider, model, useCase };
}

export type ChatModelOptions = {
  maxRetries?: BaseChatModelParams["maxRetries"];
  reasoningEffort?: string;
};

export function chatModelFromEnvironment(
  env: Environment,
  selection: ChatSelection,
  options: ChatModelOptions = {},
): BaseChatModel {
  const selectedBy = `${selection.useCase}_AI_PROVIDER`;
  const credentials = providerCredentials(env, selection.provider, selectedBy);

  return chatModelFromCredentials(credentials, selection.model, options);
}

export function chatModelFromCredentials(
  credentials: ProviderCredentials,
  model: string,
  options: ChatModelOptions = {},
): BaseChatModel {
  const maxRetries = options.maxRetries === undefined ? {} : { maxRetries: options.maxRetries };

  if (credentials.provider === "openrouter") {
    return new ChatOpenRouter({
      apiKey: credentials.apiKey,
      model,
      baseURL: credentials.baseUrl,
      temperature: 0,
      streamUsage: true,
      ...maxRetries,
      ...(options.reasoningEffort === undefined
        ? {}
        : { modelKwargs: { reasoning_effort: options.reasoningEffort } }),
    });
  }

  if (credentials.provider === "gemini") {
    return new ChatGoogleGenerativeAI({
      apiKey: credentials.apiKey,
      model,
      temperature: 0,
      baseUrl: credentials.baseUrl,
      streamUsage: true,
      ...maxRetries,
    });
  }

  if (credentials.provider === "groq") {
    const reasoningEffort = GROQ_REASONING_EFFORTS.find(
      (known) => known === options.reasoningEffort,
    );

    return new ChatGroq({
      apiKey: credentials.apiKey,
      model,
      temperature: 0,
      baseUrl: credentials.baseUrl,
      streamUsage: true,
      ...maxRetries,
      ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
    });
  }

  return new ChatOpenAI({
    apiKey: credentials.apiKey,
    model,
    temperature: 0,
    streamUsage: true,
    configuration: { baseURL: credentials.baseUrl },
    ...maxRetries,
    ...(options.reasoningEffort === undefined
      ? {}
      : { modelKwargs: { reasoning_effort: options.reasoningEffort } }),
  });
}
