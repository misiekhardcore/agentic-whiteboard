export type RoomService = {
  /** The address the app uses for health, snapshot, apply, save and revoke. */
  httpUrl: string;
  /** The shared secret the app presents to the service. */
  secret: string;
};

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** The environment names one service is configured under. */
export type ServiceKeys = {
  /** The address the browser's socket dials. */
  url: string;
  /** The address inside the deployment's network, when it has one. */
  internalUrl: string;
  secret: string;
};

export type ServiceEnvironment = Record<string, string | undefined>;

function httpOriginOf(wsUrl: string): string {
  return wsUrl.replace(/^ws/, "http").replace(/\/+$/, "");
}

/**
 * One resolver for both services: a secret is required, the internal address
 * wins when the deployment publishes one, and the socket address is turned
 * into an HTTP origin otherwise.
 */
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

/** A dead service reads as an unavailable surface, never a page that hangs. */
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
