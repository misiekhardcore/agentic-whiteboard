import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatGroq } from "@langchain/groq";
import { ChatOpenAI } from "@langchain/openai";
import { type Environment, envValue } from "@v2/config/env/read";

export const PROVIDER_PREFIXES = {
  openai: "OPENAI",
  openrouter: "OPENROUTER",
  groq: "GROQ",
  gemini: "GEMINI",
} as const;

export type ProviderName = keyof typeof PROVIDER_PREFIXES;

const PROVIDER_NAMES = Object.keys(PROVIDER_PREFIXES).join(", ");

export const EMBEDDING_PROVIDERS = ["gemini", "openai", "openrouter"] as const;

export type EmbeddingProviderName = (typeof EMBEDDING_PROVIDERS)[number];

function isProviderName(value: string): value is ProviderName {
  return Object.hasOwn(PROVIDER_PREFIXES, value);
}

export function embeddingProvider(value: string): EmbeddingProviderName | null {
  return EMBEDDING_PROVIDERS.find((provider) => provider === value) ?? null;
}

export type ProviderCredentials = {
  provider: ProviderName;
  apiKey: string;
  baseUrl: string;
};

export function providerCredentials(
  env: Environment,
  provider: string,
  selectedBy: string,
): ProviderCredentials {
  if (!isProviderName(provider)) {
    throw new Error(`${selectedBy} must be one of ${PROVIDER_NAMES}; received "${provider}".`);
  }

  const prefix = PROVIDER_PREFIXES[provider];
  const apiKey = envValue(env, `${prefix}_API_KEY`);
  const baseUrl = envValue(env, `${prefix}_BASE_URL`);
  if (apiKey === undefined) {
    throw new Error(`${prefix}_API_KEY is required when ${selectedBy} is "${provider}".`);
  }
  if (baseUrl === undefined) {
    throw new Error(`${prefix}_BASE_URL is required when ${selectedBy} is "${provider}".`);
  }

  return { provider, apiKey, baseUrl };
}

export type ChatSelection = {
  provider: ProviderName;
  model: string;
  useCase: "CHAT" | "TITLE";
};

export function chatSelectionFromEnvironment(
  env: Environment,
  useCase: "CHAT" | "TITLE",
): ChatSelection | null {
  const provider = envValue(env, `${useCase}_AI_PROVIDER`);
  const model = envValue(env, `${useCase}_AI_MODEL`);
  if (provider === undefined && model === undefined) return null;
  if (provider === undefined) {
    throw new Error(`${useCase}_AI_PROVIDER is required when ${useCase}_AI_MODEL is set.`);
  }
  if (model === undefined) {
    throw new Error(`${useCase}_AI_MODEL is required when ${useCase}_AI_PROVIDER is set.`);
  }
  if (!isProviderName(provider)) {
    throw new Error(
      `${useCase}_AI_PROVIDER must be one of ${PROVIDER_NAMES}; received "${provider}".`,
    );
  }

  return { provider, model, useCase };
}

export type ChatModelOptions = {
  maxRetries?: number;
  reasoningEffort?: string;
};

function groqReasoningEffort(
  value: string,
): "none" | "default" | "low" | "medium" | "high" | undefined {
  const choices = ["none", "default", "low", "medium", "high"];
  return choices.includes(value)
    ? (value as "none" | "default" | "low" | "medium" | "high")
    : undefined;
}

export function chatModelFromEnvironment(
  env: Environment,
  selection: ChatSelection,
  options: ChatModelOptions = {},
): BaseChatModel {
  const selectedBy = `${selection.useCase}_AI_PROVIDER`;
  const credentials = providerCredentials(env, selection.provider, selectedBy);
  const { model } = selection;

  if (credentials.provider === "gemini") {
    return new ChatGoogleGenerativeAI({
      apiKey: credentials.apiKey,
      model,
      temperature: 0,
      baseUrl: credentials.baseUrl,
    });
  }

  if (credentials.provider === "groq") {
    const reasoningEffort =
      options.reasoningEffort === undefined
        ? undefined
        : groqReasoningEffort(options.reasoningEffort);
    return new ChatGroq({
      apiKey: credentials.apiKey,
      model,
      temperature: 0,
      baseUrl: credentials.baseUrl,
      ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
    });
  }

  return new ChatOpenAI({
    apiKey: credentials.apiKey,
    model,
    temperature: 0,
    configuration: { baseURL: credentials.baseUrl },
    ...(options.maxRetries === undefined ? {} : { maxRetries: options.maxRetries }),
    ...(options.reasoningEffort === undefined
      ? {}
      : { modelKwargs: { reasoning_effort: options.reasoningEffort } }),
  });
}
