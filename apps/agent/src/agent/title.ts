import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import { type Environment, envValue } from "@v2/config/env/read";
import { CHAT_TITLE_MAX } from "@v2/contracts";
import type { SecretStores } from "@v2/db";

import {
  type ResolvedModel,
  resolveChatModelForOrganization,
  resolveModelFromStoredSecret,
} from "./model";
import { errorStatusOf, type ModelCallResult, sanitizeErrorReason, usageOf } from "./model-usage";
import {
  chatModelFromCredentials,
  chatSelectionFromEnvironment,
  providerCredentials,
} from "./providers";

export const TITLE_SOURCE_MAX_LENGTH = 2_000;

const TITLE_TIMEOUT_MS = 15_000;

const TITLE_PROMPT = [
  "Name the conversation in one short line.",
  "Say what it is about, in the language of the messages.",
  "Use no quotes and no closing full stop, and at most 120 characters.",
].join(" ");

export type TitleModelEnvironment = Environment;

export function resolveTitleModelFromEnvironment(
  env: TitleModelEnvironment = process.env,
): ResolvedModel | null {
  const selection = chatSelectionFromEnvironment(env, "TITLE");
  if (selection === null) return null;

  const reasoningEffort = envValue(env, "TITLE_AI_REASONING_EFFORT");
  const credentials = providerCredentials(env, selection.provider, "TITLE_AI_PROVIDER");
  const model = chatModelFromCredentials(credentials, selection.model, {
    maxRetries: 0,
    ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
  });

  return {
    model,
    provider: selection.provider,
    modelName: selection.model,
    source: "deployment",
    useCase: "title",
    secret: null,
    apiKey: credentials.apiKey,
    redactions: [credentials.apiKey],
  };
}

export function titleModelFromEnvironment(
  env: TitleModelEnvironment = process.env,
): BaseChatModel | null {
  return resolveTitleModelFromEnvironment(env)?.model ?? null;
}

export async function resolveTitleModelForOrganization(input: {
  organizationId: string;
  secrets: SecretStores | null;
  env?: TitleModelEnvironment;
  fallbackModel?: BaseChatModel | null;
  fallback?: ResolvedModel | null;
}): Promise<ResolvedModel | null> {
  const env = input.env ?? process.env;
  const secret =
    input.secrets === null
      ? null
      : await input.secrets.findOne({
          organizationId: input.organizationId,
          useCase: "title",
        });
  const reasoningEffort = envValue(env, "TITLE_AI_REASONING_EFFORT");
  const options = {
    maxRetries: 0,
    ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
  };

  if (secret !== null) {
    return resolveModelFromStoredSecret({ secret, env, options, useCase: "title" });
  }

  try {
    const selection = chatSelectionFromEnvironment(env, "TITLE");
    if (selection !== null) {
      const credentials = providerCredentials(env, selection.provider, "TITLE_AI_PROVIDER");
      return {
        model: chatModelFromCredentials(credentials, selection.model, options),
        provider: selection.provider,
        modelName: selection.model,
        source: "deployment",
        useCase: "title",
        secret: null,
        apiKey: credentials.apiKey,
        redactions: [credentials.apiKey],
      };
    }
  } catch (error) {
    console.error("[ai] titles", sanitizeErrorReason(error));
  }

  if (input.fallback !== undefined && input.fallback !== null) {
    return { ...input.fallback, useCase: "title" };
  }

  if (input.fallbackModel !== undefined && input.fallbackModel !== null) {
    return {
      model: input.fallbackModel,
      provider: "openai",
      modelName: "test-model",
      source: "deployment",
      useCase: "title",
      secret: null,
      apiKey: null,
      redactions: [],
    };
  }

  const chat = await resolveChatModelForOrganization(input);
  return chat === null ? null : { ...chat, useCase: "title" };
}

export async function titleModelForOrganization(input: {
  organizationId: string;
  secrets: SecretStores | null;
  env?: TitleModelEnvironment;
  fallbackModel?: BaseChatModel | null;
  fallback?: ResolvedModel | null;
}): Promise<BaseChatModel | null> {
  return (await resolveTitleModelForOrganization(input))?.model ?? null;
}

export function isFirstTurn(messages: readonly BaseMessage[]): boolean {
  const prompts = messages.filter((message) => HumanMessage.isInstance(message));
  if (prompts.length !== 1) return false;

  return messages.some(
    (message) => AIMessage.isInstance(message) && message.text.trim().length > 0,
  );
}

export function titleSource(messages: readonly BaseMessage[]): string {
  const promptAt = messages.findIndex((message) => HumanMessage.isInstance(message));
  if (promptAt === -1) return "";

  const reply = messages
    .slice(promptAt + 1)
    .find((message) => AIMessage.isInstance(message) && message.text.trim().length > 0);

  const source = [messages[promptAt], reply]
    .filter((message): message is BaseMessage => message !== undefined)
    .map((message) => message.text.trim())
    .join("\n\n");

  return source.slice(0, TITLE_SOURCE_MAX_LENGTH);
}

const SURROUNDING_QUOTES = /^["'“”‘’`]+|["'“”‘’`]+$/g;

export function cleanTitle(reply: string): string {
  const line = reply.split("\n").find((one) => one.trim().length > 0) ?? "";

  return line
    .replace(/\s+/g, " ")
    .trim()
    .replace(SURROUNDING_QUOTES, "")
    .trim()
    .replace(/\.$/, "")
    .trim()
    .slice(0, CHAT_TITLE_MAX)
    .trim();
}

export type TitleSubject = {
  rename(id: string, title: string): Promise<unknown>;
};

export async function nameThread(input: {
  threadId: string;
  messages: readonly BaseMessage[];
  model: BaseChatModel | null;
  threads: TitleSubject;
  redactions?: readonly string[];
  onModelCall?: (call: ModelCallResult) => void;
  onModelFailure?: (reason: string) => void | Promise<void>;
}): Promise<boolean> {
  const { threadId, messages, model, threads } = input;
  if (model === null) return false;

  const redactions = input.redactions ?? [];
  const started = Date.now();

  try {
    const source = titleSource(messages);
    if (source.length === 0) return false;

    const reply = await model.invoke([new SystemMessage(TITLE_PROMPT), new HumanMessage(source)], {
      signal: AbortSignal.timeout(TITLE_TIMEOUT_MS),
    });

    const usage = usageOf(reply);
    input.onModelCall?.({
      inputTokens: usage?.inputTokens ?? 0,
      outputTokens: usage?.outputTokens ?? 0,
      cachedTokens: usage?.cachedTokens ?? 0,
      latencyMs: Date.now() - started,
      status: "success",
      errorReason: null,
    });

    const title = cleanTitle(reply.text);
    if (title.length === 0) throw new Error("The title endpoint answered nothing usable.");

    await threads.rename(threadId, title);
    return true;
  } catch (error) {
    const status = errorStatusOf(error);
    if (status === 401 || status === 429) {
      const failureStatus = status === 401 ? "auth_error" : "rate_limited";
      const reason = status === 401 ? "model-unauthorized" : "model-rate-limited";
      input.onModelCall?.({
        inputTokens: 0,
        outputTokens: 0,
        cachedTokens: 0,
        latencyMs: Date.now() - started,
        status: failureStatus,
        errorReason: sanitizeErrorReason(error, redactions),
      });
      await input.onModelFailure?.(reason);
    }

    console.error("[ai] titles", sanitizeErrorReason(error, redactions));
    return false;
  }
}
