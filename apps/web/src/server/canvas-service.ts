export type CanvasService = {
  /** The address the browser's socket dials. */
  wsUrl: string;
  /** The address the app uses for health and the room's HTTP doors. */
  httpUrl: string;
  /** The shared secret the app signs with and presents to the service. */
  secret: string;
};

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type CanvasServiceEnvironment = {
  CANVAS_SERVICE_URL?: string;
  CANVAS_SERVICE_INTERNAL_URL?: string;
  CANVAS_SERVICE_SECRET?: string;
};

export function resolveCanvasService(
  env: CanvasServiceEnvironment = process.env as CanvasServiceEnvironment,
): CanvasService | null {
  const wsUrl = env.CANVAS_SERVICE_URL;
  const secret = env.CANVAS_SERVICE_SECRET;
  if (wsUrl === undefined || wsUrl.length === 0) return null;
  if (secret === undefined || secret.length === 0) return null;

  return {
    wsUrl,
    httpUrl: env.CANVAS_SERVICE_INTERNAL_URL ?? httpOriginOf(wsUrl),
    secret,
  };
}

function httpOriginOf(wsUrl: string): string {
  return wsUrl.replace(/^ws/, "http").replace(/\/+$/, "");
}

export async function probeCanvasService(
  service: CanvasService | null,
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
