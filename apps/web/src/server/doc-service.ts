import { probeService } from "@v2/room-client";

import { resolveWebRoomService } from "./room-service";
import type { WebRoomService } from "./room-service";

export type { FetchLike } from "./room-service";
export type DocService = WebRoomService;

const DOC_SERVICE_KEYS = {
  url: "DOC_SERVICE_URL",
  internalUrl: "DOC_SERVICE_INTERNAL_URL",
  secret: "DOC_SERVICE_SECRET",
};

export function resolveDocService(
  env: Record<string, string | undefined> = process.env,
): DocService | null {
  return resolveWebRoomService(env, DOC_SERVICE_KEYS);
}

export const probeDocService = probeService;
