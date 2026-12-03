import { probeService, serviceFromEnvironment } from "@v2/room-client";
import type { FetchLike, RoomService } from "@v2/room-client";

/** A room service the browser also dials, so the socket address travels too. */
export type WebRoomService = RoomService & {
  /** The address the browser's socket dials. */
  wsUrl: string;
};

/** The environment names one room service is configured under. */
export type WebRoomServiceKeys = {
  url: string;
  internalUrl: string;
  secret: string;
};

/**
 * The app's view of a room service: the shared resolver owns the address, the
 * secret and the internal-address preference, and the socket address the
 * browser dials is kept beside them. A deployment with no service is a
 * supported state, and answers null.
 */
export function resolveWebRoomService(
  env: Record<string, string | undefined>,
  keys: WebRoomServiceKeys,
): WebRoomService | null {
  const service = serviceFromEnvironment(env, keys);
  const wsUrl = env[keys.url];
  if (service === null || wsUrl === undefined || wsUrl.length === 0) return null;

  return { wsUrl, ...service };
}

export const probeWebRoomService = probeService;
export type { FetchLike };
