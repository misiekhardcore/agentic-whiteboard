const DEFAULT_AGENT_URL = process.env.AGENT_URL_DEFAULT ?? "http://127.0.0.1:3002";

export function agentBaseUrl(): string {
  const url = process.env.AGENT_URL;
  return url === undefined || url.length === 0 ? DEFAULT_AGENT_URL : url.replace(/\/+$/, "");
}
