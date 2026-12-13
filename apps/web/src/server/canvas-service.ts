import type { Environment } from "@v2/config/env/read";
import { probeService } from "@v2/room-client";

import { resolveWebRoomService } from "./room-service";
import type { WebRoomService } from "./room-service";

export type CanvasService = WebRoomService;

const CANVAS_SERVICE_KEYS = {
  url: "CANVAS_SERVICE_URL",
  internalUrl: "CANVAS_SERVICE_INTERNAL_URL",
  secret: "CANVAS_SERVICE_SECRET",
};

export function resolveCanvasService(env: Environment = process.env): CanvasService | null {
  return resolveWebRoomService(env, CANVAS_SERVICE_KEYS);
}

export const probeCanvasService = probeService;
