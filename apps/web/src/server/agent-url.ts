import { optional, required } from "@v2/config/env/read";
import { bearerHeader } from "@v2/http";

const DEFAULT_AGENT_URL = "http://127.0.0.1:3002";

export function agentBaseUrl(): string {
  const fallback = optional(process.env, "AGENT_URL_DEFAULT", DEFAULT_AGENT_URL);

  return optional(process.env, "AGENT_URL", fallback).replace(/\/+$/, "");
}

export function agentServiceSecret(): string {
  return required(
    process.env,
    "AGENT_SERVICE_SECRET",
    "it authenticates the web app's agent calls.",
  );
}

export function agentHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { ...extra, authorization: bearerHeader(agentServiceSecret()) };
}
