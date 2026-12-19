import { AIMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import type { LlmUsageStatus, ModelProvider, ModelSource } from "@v2/contracts";

export const ERROR_REASON_MAX = 300;

export type ModelIdentity = {
  provider: ModelProvider;
  model: string;
  source: ModelSource;
};

export type ModelCallUsage = {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
};

export type ModelCallResult = ModelCallUsage & {
  latencyMs: number;
  status: LlmUsageStatus;
  errorReason: string | null;
};

function tokenCount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function cachedCountOf(reported: Record<string, unknown>): number {
  const details =
    (typeof reported.prompt_tokens_details === "object" && reported.prompt_tokens_details !== null
      ? (reported.prompt_tokens_details as Record<string, unknown>)
      : null) ??
    (typeof reported.input_tokens_details === "object" && reported.input_tokens_details !== null
      ? (reported.input_tokens_details as Record<string, unknown>)
      : null);

  return (
    tokenCount(reported.cached_tokens) ??
    tokenCount(reported.cache_read_input_tokens) ??
    tokenCount(details?.cached_tokens) ??
    tokenCount(details?.cache_read) ??
    0
  );
}

function providerUsageOf(value: unknown): ModelCallUsage | null {
  if (typeof value !== "object" || value === null) return null;

  const reported = value as Record<string, unknown>;
  const inputTokens =
    tokenCount(reported.input_tokens) ??
    tokenCount(reported.prompt_tokens) ??
    tokenCount(reported.inputTokens) ??
    tokenCount(reported.promptTokens);
  const outputTokens =
    tokenCount(reported.output_tokens) ??
    tokenCount(reported.completion_tokens) ??
    tokenCount(reported.outputTokens) ??
    tokenCount(reported.completionTokens);

  if (inputTokens === null || outputTokens === null) return null;

  return { inputTokens, outputTokens, cachedTokens: cachedCountOf(reported) };
}

export function usageOf(message: BaseMessage): ModelCallUsage | null {
  const usageMetadata = AIMessage.isInstance(message) ? message.usage_metadata : undefined;

  if (usageMetadata !== undefined) {
    return {
      inputTokens: usageMetadata.input_tokens,
      outputTokens: usageMetadata.output_tokens,
      cachedTokens: usageMetadata.input_token_details?.cache_read ?? 0,
    };
  }

  const metadata = message.response_metadata;
  if (typeof metadata !== "object" || metadata === null) return null;

  const reported = metadata as Record<string, unknown>;
  return providerUsageOf(reported.tokenUsage) ?? providerUsageOf(reported.usage);
}

function errorChain(error: unknown): unknown[] {
  const chain: unknown[] = [];
  let current: unknown = error;

  for (let depth = 0; depth < 6 && current !== null && current !== undefined; depth += 1) {
    chain.push(current);
    if (typeof current !== "object") break;
    current = (current as { cause?: unknown }).cause;
  }

  return chain;
}

export function errorStatusOf(error: unknown): number | null {
  for (const current of errorChain(error)) {
    if (typeof current !== "object" || current === null) continue;

    const record = current as { status?: unknown; statusCode?: unknown };
    const status = record.status ?? record.statusCode;
    if (typeof status === "number" && Number.isFinite(status)) return status;
  }

  return null;
}

function messageOf(error: unknown): string {
  for (const current of errorChain(error)) {
    if (current instanceof Error && current.message.trim().length > 0) return current.message;
    if (typeof current === "string" && current.trim().length > 0) return current;
  }

  return "The provider refused the call.";
}

export function sanitizeErrorReason(error: unknown, redactions: readonly string[] = []): string {
  let text = messageOf(error);
  for (const secret of redactions) {
    if (secret.length > 0) text = text.split(secret).join("[redacted]");
  }

  return text.slice(0, ERROR_REASON_MAX);
}
