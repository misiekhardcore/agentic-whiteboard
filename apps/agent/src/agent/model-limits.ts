export type ProviderLimit = "size" | "rate";

const SIZE_LIMIT =
  /request too large|too many tokens|context length|maximum context|reduce the length|prompt is too long/i;
const RATE_LIMIT =
  /rate limit|tokens per minute|token per minute|too many requests|quota exceeded|exceeded your current quota|\btpm\b/i;

export const RATE_LIMIT_MAX_WAIT_MS = 60_000;

export const RATE_LIMIT_FALLBACK_MS = 10_000;

type ChainLink = {
  status?: unknown;
  statusCode?: unknown;
  message?: unknown;
  headers?: unknown;
  cause?: unknown;
};

const MAX_CHAIN_DEPTH = 6;

function isChainLink(value: unknown): value is ChainLink {
  return typeof value === "object" && value !== null;
}

function* chainOf(error: unknown): Generator<ChainLink> {
  let current: unknown = error;

  for (let depth = 0; depth < MAX_CHAIN_DEPTH && isChainLink(current); depth += 1) {
    yield current;
    current = current.cause;
  }
}

export function limitKindOf(error: unknown): ProviderLimit | null {
  for (const link of chainOf(error)) {
    const message = typeof link.message === "string" ? link.message : "";
    const status = link.status ?? link.statusCode;

    if (SIZE_LIMIT.test(message) || status === 413) return "size";
    if (RATE_LIMIT.test(message) || status === 429) return "rate";
  }

  return null;
}

function headerFrom(error: unknown, name: string): string | null {
  for (const link of chainOf(error)) {
    const headers = link.headers;
    if (typeof headers !== "object" || headers === null) continue;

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

  for (const link of chainOf(error)) {
    if (!(link instanceof Error)) break;
    messages.push(link.message);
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
