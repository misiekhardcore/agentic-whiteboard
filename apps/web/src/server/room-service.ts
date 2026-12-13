import { type Environment, envValue } from "@v2/config/env/read";
import { serviceFromEnvironment } from "@v2/room-client";
import type { RoomService } from "@v2/room-client";

export type WebRoomService = RoomService & {
  wsUrl: string;
};

export type WebRoomServiceKeys = {
  url: string;
  internalUrl: string;
  secret: string;
};

export function resolveWebRoomService(
  env: Environment,
  keys: WebRoomServiceKeys,
): WebRoomService | null {
  const service = serviceFromEnvironment(env, keys);
  const wsUrl = envValue(env, keys.url);
  if (service === null || wsUrl === undefined) return null;

  return { wsUrl, ...service };
}
