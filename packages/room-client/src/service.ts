import type { DocAppType } from "@v2/collab/app-type";
import type { Environment } from "@v2/config/env/read";
import { envValue } from "@v2/config/env/read";
import { createClient } from "@v2/http/client";

export type RoomService = {
  httpUrl: string;
  secret: string;
};

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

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
    const client = createClient<DocAppType>(service.httpUrl, {
      bearer: service.secret,
      fetch: fetchImpl,
      timeoutMs: 1_000,
    });
    const response = await client.health.$get();

    return response.ok;
  } catch {
    return false;
  }
}
