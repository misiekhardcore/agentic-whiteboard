import type { Environment } from "@v2/config/env/read";
import { envValue } from "@v2/config/env/read";

export type RoomService = {
  httpUrl: string;
  secret: string;
};

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type ServiceKeys = {
  url: string;
  internalUrl: string;
  secret: string;
};

export type ServiceEnvironment = Environment;

function httpOriginOf(wsUrl: string): string {
  return wsUrl.replace(/^ws/, "http").replace(/\/+$/, "");
}

export function serviceFromEnvironment(
  env: ServiceEnvironment,
  keys: ServiceKeys,
): RoomService | null {
  const secret = envValue(env, keys.secret);
  if (secret === undefined) return null;

  const internal = envValue(env, keys.internalUrl);
  if (internal !== undefined) {
    return { httpUrl: internal.replace(/\/+$/, ""), secret };
  }

  const wsUrl = envValue(env, keys.url);
  if (wsUrl === undefined) return null;

  return { httpUrl: httpOriginOf(wsUrl), secret };
}

export async function probeService(
  service: RoomService | null,
  fetchImpl: FetchLike = fetch,
): Promise<boolean> {
  if (service === null) return false;

  try {
    const response = await fetchImpl(`${service.httpUrl}/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(1_000),
    });

    return response.ok;
  } catch {
    return false;
  }
}
