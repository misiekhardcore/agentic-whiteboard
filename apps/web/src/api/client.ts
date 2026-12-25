import type { Outcome } from "@v2/contracts";
import { createClient, parseHttpError } from "@v2/http/client";
import type { ClientOptions, HttpFailureDetail } from "@v2/http/client";

import type { WebAppType } from "@/src/server/api/app-type";

export const AGENT_TURNS_URL = "/api/agent/turns";

export type ApiOutcome<Output extends Record<string, unknown>> = Outcome<Output, HttpFailureDetail>;

type ApiClientOptions = Pick<ClientOptions, "fetch" | "timeoutMs">;

export function apiClient(options: ApiClientOptions = {}) {
  const send =
    options.fetch ??
    ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));

  return createClient<WebAppType>("", {
    fetch: send,
    timeoutMs: options.timeoutMs,
  });
}

export async function apiOutcome<Output extends Record<string, unknown>>(
  call: () => Promise<Response>,
  read: (body: unknown) => Output | null,
  fallback: string,
): Promise<ApiOutcome<Output>> {
  let response: Response;
  try {
    response = await call();
  } catch {
    return { ok: false, status: 0, error: fallback };
  }

  if (!response.ok) return parseHttpError(response, fallback);

  const output = read(await response.json().catch(() => null));
  if (output === null) return { ok: false, status: response.status, error: fallback };

  return { ok: true, ...output };
}
