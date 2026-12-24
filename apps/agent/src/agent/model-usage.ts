import { AIMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import type { LlmUsageStatus } from "@v2/contracts";

export const ERROR_REASON_MAX = 300;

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

function objectOf(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : null;
}

function cachedCountOf(reported: Record<string, unknown>): number {
  const promptDetails = objectOf(reported.prompt_tokens_details);

  return (
    tokenCount(reported.cache_read_input_tokens) ?? tokenCount(promptDetails?.cached_tokens) ?? 0
  );
}

function providerUsageOf(value: unknown): ModelCallUsage | null {
  const reported = objectOf(value);
  if (reported === null) return null;

  const inputTokens =
    tokenCount(reported.input_tokens) ??
    tokenCount(reported.prompt_tokens) ??
    tokenCount(reported.inputTokens);
  const outputTokens =
    tokenCount(reported.output_tokens) ??
    tokenCount(reported.completion_tokens) ??
    tokenCount(reported.outputTokens);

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

  const reported = objectOf(message.response_metadata);
  if (reported === null) return null;

  return providerUsageOf(reported.tokenUsage) ?? providerUsageOf(reported.usage);
}

function errorChain(error: unknown): unknown[] {
  const chain: unknown[] = [];
  let current: unknown = error;

  for (let depth = 0; depth < 6 && current !== null && current !== undefined; depth += 1) {
    chain.push(current);
    if (typeof current !== "object") break;
    current = "cause" in current ? current.cause : undefined;
  }

  return chain;
}

export function errorStatusOf(error: unknown): number | null {
  for (const current of errorChain(error)) {
    if (typeof current !== "object" || current === null) continue;

    const status = "status" in current ? current.status : undefined;
    const statusCode = "statusCode" in current ? current.statusCode : undefined;
    for (const candidate of [status, statusCode]) {
      if (typeof candidate === "number" && Number.isFinite(candidate)) return candidate;
    }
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

export type ModelFailure = {
  status: "auth_error" | "rate_limited";
  reason: "model-unauthorized" | "model-rate-limited";
};

export function failureOf(error: unknown): ModelFailure | null {
  const status = errorStatusOf(error);
  if (status === 401) return { status: "auth_error", reason: "model-unauthorized" };
  if (status === 429) return { status: "rate_limited", reason: "model-rate-limited" };

  return null;
}

export function successCall(usage: ModelCallUsage | null, latencyMs: number): ModelCallResult {
  return {
    inputTokens: usage?.inputTokens ?? 0,
    outputTokens: usage?.outputTokens ?? 0,
    cachedTokens: usage?.cachedTokens ?? 0,
    latencyMs,
    status: "success",
    errorReason: null,
  };
}

export function failureCall(
  failure: ModelFailure,
  error: unknown,
  redactions: readonly string[],
  latencyMs: number,
): ModelCallResult {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cachedTokens: 0,
    latencyMs,
    status: failure.status,
    errorReason: sanitizeErrorReason(error, redactions),
  };
}
