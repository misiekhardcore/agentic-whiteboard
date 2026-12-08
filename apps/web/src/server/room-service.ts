import { serviceFromEnvironment } from "@v2/room-client";
import type { FetchLike, RoomService } from "@v2/room-client";

export type WebRoomService = RoomService & {
  wsUrl: string;
};

export type WebRoomServiceKeys = {
  url: string;
  internalUrl: string;
  secret: string;
};

export function resolveWebRoomService(
  env: Record<string, string | undefined>,
  keys: WebRoomServiceKeys,
): WebRoomService | null {
  const service = serviceFromEnvironment(env, keys);
  const wsUrl = env[keys.url];
  if (service === null || wsUrl === undefined || wsUrl.length === 0) return null;

  return { wsUrl, ...service };
}

export type { FetchLike };
