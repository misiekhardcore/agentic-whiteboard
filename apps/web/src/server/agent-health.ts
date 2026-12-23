import { readAgentServiceHealth } from "./agent-client";

export type AgentHealth = { status: "up"; service: string } | { status: "down"; detail: string };

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

type Options = {
  url?: string;
  fetchImpl?: FetchLike;
};

function urlOf(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

export async function readAgentHealth(options: Options = {}): Promise<AgentHealth> {
  const fetchImpl = options.fetchImpl;

  return readAgentServiceHealth({
    ...(options.url === undefined ? {} : { baseUrl: options.url }),
    ...(fetchImpl === undefined
      ? {}
      : {
          fetch: (input: Parameters<typeof fetch>[0], init?: RequestInit) =>
            fetchImpl(urlOf(input), init ?? {}),
        }),
  });
}
