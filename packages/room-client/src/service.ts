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

export type ServiceEnvironment = Record<string, string | undefined>;

function httpOriginOf(wsUrl: string): string {
  return wsUrl.replace(/^ws/, "http").replace(/\/+$/, "");
}

export function serviceFromEnvironment(
  env: ServiceEnvironment,
  keys: ServiceKeys,
): RoomService | null {
  const secret = env[keys.secret];
  if (secret === undefined || secret.length === 0) return null;

  const internal = env[keys.internalUrl];
  if (internal !== undefined && internal.length > 0) {
    return { httpUrl: internal.replace(/\/+$/, ""), secret };
  }

  const wsUrl = env[keys.url];
  if (wsUrl === undefined || wsUrl.length === 0) return null;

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
