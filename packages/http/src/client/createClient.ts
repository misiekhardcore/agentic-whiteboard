import type { Hono } from "hono";
import { hc } from "hono/client";

type HonoApp<AppType> =
  AppType extends Hono<infer Env, infer Schema, infer BasePath>
    ? Hono<Env, Schema, BasePath>
    : never;

export type BearerSource = string | (() => string | Promise<string>);

export type ClientOptions = {
  bearer?: BearerSource;
  timeoutMs?: number;
  fetch?: typeof fetch;
};

function signalFor(
  current: AbortSignal | null | undefined,
  timeoutMs: number | undefined,
): AbortSignal | undefined {
  if (timeoutMs === undefined) return current ?? undefined;

  const timeout = AbortSignal.timeout(timeoutMs);
  return current ? AbortSignal.any([current, timeout]) : timeout;
}

export function createClient<AppType>(baseUrl: string, options: ClientOptions = {}) {
  const sendFetch = options.fetch ?? globalThis.fetch;

  const headers = async (): Promise<Record<string, string>> => {
    if (options.bearer === undefined) return {};

    const bearer = typeof options.bearer === "function" ? await options.bearer() : options.bearer;

    return { authorization: `Bearer ${bearer}` };
  };

  const send: typeof fetch = (input, init) => {
    const signal = signalFor(init?.signal, options.timeoutMs);
    return sendFetch(input, signal === undefined ? init : { ...init, signal });
  };

  return hc<HonoApp<AppType>>(baseUrl, {
    fetch: send,
    headers,
    init: { credentials: "include" },
  });
}
