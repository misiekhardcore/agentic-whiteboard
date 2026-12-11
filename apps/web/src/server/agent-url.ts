import { bearerHeader } from "@v2/http";

const DEFAULT_AGENT_URL = process.env.AGENT_URL_DEFAULT ?? "http://127.0.0.1:3002";

export function agentBaseUrl(): string {
  const url = process.env.AGENT_URL;
  return url === undefined || url.length === 0 ? DEFAULT_AGENT_URL : url.replace(/\/+$/, "");
}

export function agentServiceSecret(): string {
  const secret = process.env.AGENT_SERVICE_SECRET;
  if (secret === undefined || secret.length === 0) {
    throw new Error(
      "AGENT_SERVICE_SECRET is required: it authenticates the web app's agent calls.",
    );
  }

  return secret;
}

export function agentHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { ...extra, authorization: bearerHeader(agentServiceSecret()) };
}
