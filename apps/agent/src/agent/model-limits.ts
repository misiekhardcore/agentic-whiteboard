export type ProviderLimit = "size" | "rate";

const SIZE_LIMIT =
  /request too large|too many tokens|context length|maximum context|reduce the length|prompt is too long/i;
const RATE_LIMIT =
  /rate limit|tokens per minute|token per minute|too many requests|quota exceeded|exceeded your current quota|\btpm\b/i;

export const RATE_LIMIT_MAX_WAIT_MS = 60_000;

export const RATE_LIMIT_FALLBACK_MS = 10_000;

export function limitKindOf(error: unknown): ProviderLimit | null {
  let current: unknown = error;

  for (let depth = 0; depth < 6 && current !== null && typeof current === "object"; depth += 1) {
    const status = "status" in current ? current.status : undefined;
    const statusCode = "statusCode" in current ? current.statusCode : undefined;
    const message =
      "message" in current && typeof current.message === "string" ? current.message : "";

    const value = status ?? statusCode;

    if (SIZE_LIMIT.test(message) || value === 413) return "size";
    if (RATE_LIMIT.test(message) || value === 429) return "rate";

    current = "cause" in current ? current.cause : undefined;
  }

  return null;
}

function headerFrom(error: unknown, name: string): string | null {
  let current: unknown = error;

  for (let depth = 0; depth < 6 && current !== null && typeof current === "object"; depth += 1) {
    const headers = "headers" in current ? current.headers : undefined;

    if (typeof headers === "object" && headers !== null) {
      const read = "get" in headers ? headers.get : undefined;

      if (typeof read === "function") {
        const value: unknown = read.call(headers, name);
        if (typeof value === "string" && value.length > 0) return value;
      }

      const entry = Object.entries(headers).find(
        ([key]) => key === name || key === name.toLowerCase(),
      );
      const value: unknown = entry?.[1];
      if (typeof value === "string" && value.length > 0) return value;
    }

    current = "cause" in current ? current.cause : undefined;
  }

  return null;
}

function durationMsOf(text: string): number | null {
  const match = /^(?:(\d+(?:\.\d+)?)m)?(\d+(?:\.\d+)?)s$/.exec(text.trim());
  if (match === null) return null;

  const minutes = match[1] === undefined ? 0 : Number(match[1]);
  const seconds = Number(match[2]);
  if (!Number.isFinite(minutes) || !Number.isFinite(seconds)) return null;

  return Math.round(minutes * 60_000 + seconds * 1_000);
}

export function messageChain(error: unknown): string {
  const messages: string[] = [];
  let current: unknown = error;

  for (let depth = 0; depth < 6 && current instanceof Error; depth += 1) {
    messages.push(current.message);
    current = "cause" in current ? current.cause : undefined;
  }

  return messages.join(" | ");
}

export function rateLimitDelayMs(error: unknown): number | null {
  const retryAfter = headerFrom(error, "retry-after");
  if (retryAfter !== null) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return Math.max(0, Math.round(seconds * 1_000));

    const at = Date.parse(retryAfter);
    if (Number.isFinite(at)) return Math.max(0, at - Date.now());
  }

  const reset = headerFrom(error, "x-ratelimit-reset-tokens");
  if (reset !== null) {
    const fromReset = durationMsOf(reset);
    if (fromReset !== null) return fromReset;
  }

  const hint = /try again in ([\d.]+(?:m[\d.]+)?s)/i.exec(messageChain(error));
  return hint === null ? null : durationMsOf(hint[1] ?? "");
}

export function pauseFor(ms: number, signal?: AbortSignal): Promise<void> {
  const timer = new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

  if (signal === undefined) return timer;

  const cancelled = new Promise<void>((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }

    signal.addEventListener("abort", () => resolve(), { once: true });
  });

  return Promise.race([timer, cancelled]);
}
