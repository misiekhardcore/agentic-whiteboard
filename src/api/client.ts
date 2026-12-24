import { hc } from "hono/client";

import type { WebAppType } from "@/src/server/api/app-type";

export type Outcome<Output = Record<string, unknown>, Detail = Record<string, unknown>> =
  ({ ok: true } & Output) | ({ ok: false } & Detail);

export type HttpFailureDetail = {
  status: number;
  error: string;
  code?: string;
};

export type HttpFailure = Outcome<never, HttpFailureDetail>;

export type ClientOptions = {
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
};

export function createClient(options: ClientOptions = {}): ReturnType<typeof hc<WebAppType>> {
  const baseUrl = options.baseUrl ?? "/";
  const sendFetch = options.fetch ?? globalThis.fetch;

  const send: typeof fetch = (input, init) => {
    if (options.timeoutMs === undefined) return sendFetch(input, init);

    const timeout = AbortSignal.timeout(options.timeoutMs);
    const inputSignal = init?.signal ?? undefined;
    const signal = inputSignal === undefined ? timeout : AbortSignal.any([inputSignal, timeout]);

    return sendFetch(input, { ...init, signal });
  };

  return hc<WebAppType>(baseUrl, {
    fetch: send,
    init: { credentials: "include" },
  });
}

export const client = hc<WebAppType>("/", { init: { credentials: "include" } });
export const api = client;
export const webClient = client;

export default client;

export async function parseHttpError(response: {
  status: number;
  json(): Promise<unknown>;
}): Promise<HttpFailure> {
  const body: unknown = await response.json().catch(() => null);
  const record =
    typeof body === "object" && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const error = typeof record.error === "string" ? record.error : "The request failed.";
  const code = typeof record.code === "string" ? record.code : undefined;

  return { ok: false, status: response.status, error, code };
}
