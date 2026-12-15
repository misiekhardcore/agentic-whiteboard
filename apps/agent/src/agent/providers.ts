import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatGroq } from "@langchain/groq";
import { ChatOpenAI } from "@langchain/openai";
import { type Environment, envValue, required, requiredAll } from "@v2/config/env/read";

export const PROVIDER_PREFIXES = {
  openai: "OPENAI",
  openrouter: "OPENROUTER",
  groq: "GROQ",
  gemini: "GEMINI",
} as const;

export type ProviderName = keyof typeof PROVIDER_PREFIXES;

export type ProviderCredentials = {
  provider: ProviderName;
  apiKey: string;
  baseUrl: string;
};

export function providerCredentials(
  env: Environment,
  provider: ProviderName,
  selectedBy: string,
): ProviderCredentials {
  const prefix = PROVIDER_PREFIXES[provider];
  const apiKey = required(env, `${prefix}_API_KEY`, `"${selectedBy}" selects ${provider}.`);
  const baseUrl = required(env, `${prefix}_BASE_URL`, `"${selectedBy}" selects ${provider}.`);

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
  const providerName = `${useCase}_AI_PROVIDER`;
  const modelName = `${useCase}_AI_MODEL`;
  if (envValue(env, providerName) === undefined && envValue(env, modelName) === undefined) {
    return null;
  }

  const selected = requiredAll(
    env,
    [providerName, modelName] as const,
    (missing) =>
      `${missing.join(" and ")} ${missing.length === 1 ? "is" : "are"} required: set both ${providerName} and ${modelName}.`,
  );

  return {
    provider: selected[providerName] as ProviderName,
    model: selected[modelName] as string,
    useCase,
  };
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
