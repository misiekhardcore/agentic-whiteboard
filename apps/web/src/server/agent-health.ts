import { agentBaseUrl, agentHeaders } from "./agent-url";

export type AgentHealth = { status: "up"; service: string } | { status: "down"; detail: string };

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

type Options = {
  url?: string;
  fetchImpl?: FetchLike;
};

export async function readAgentHealth(options: Options = {}): Promise<AgentHealth> {
  const url = (options.url ?? agentBaseUrl()).replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  const headers = agentHeaders();

  try {
    const response = await fetchImpl(`${url}/health`, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(1000),
    });

    if (!response.ok) {
      return { status: "down", detail: `HTTP ${response.status}` };
    }

    const body: unknown = await response.json();
    const service =
      typeof body === "object" &&
      body !== null &&
      "service" in body &&
      typeof body.service === "string"
        ? body.service
        : "agent";

    return { status: "up", service };
  } catch {
    return { status: "down", detail: "unreachable" };
  }
}
