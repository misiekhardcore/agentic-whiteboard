import type { ServerResponse } from "node:http";

import { RoomOwnerError } from "@v2/contracts";
import type { RoomOwnerErrorCode } from "@v2/contracts";

import { sendJson } from "./json";

/** The status a room owner's refusal code stands for. */
export function statusForRoomOwnerError(code: RoomOwnerErrorCode): number {
  switch (code) {
    case "invalid-ops":
      return 400;
    case "room-not-found":
      return 404;
    case "room-revoked":
    case "duplicate-id":
    case "stale-action":
    case "apply-refused":
      return 409;
  }
}

/**
 * Answers with the room owner's refusal, or with a `409 apply-refused` for an
 * error the owner did not classify — a room held elsewhere, typically.
 */
export function sendRoomOwnerError(
  response: ServerResponse,
  error: unknown,
  fallbackMessage = "The room is held elsewhere.",
): void {
  if (error instanceof RoomOwnerError) {
    sendJson(response, statusForRoomOwnerError(error.code), {
      error: error.message,
      code: error.code,
    });
    return;
  }

  sendJson(response, 409, {
    error: error instanceof Error ? error.message : fallbackMessage,
    code: "apply-refused",
  });
}
