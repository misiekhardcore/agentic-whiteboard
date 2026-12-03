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

/**
 * The app's view of the document room owner. A deployment without it is a
 * supported state: the workspace renders, and only the document surface is
 * unavailable.
 */
export function resolveDocService(
  env: Record<string, string | undefined> = process.env,
): DocService | null {
  return resolveWebRoomService(env, DOC_SERVICE_KEYS);
}

/** A dead service reads as an unavailable surface, never a page that hangs. */
export const probeDocService = probeService;
