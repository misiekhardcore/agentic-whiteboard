import type { ServerResponse } from "node:http";

import { RoomOwnerError } from "@v2/contracts";
import type { RoomOwnerErrorCode } from "@v2/contracts";

import { sendJson } from "./json";

/** The status a room owner's refusal code stands for. */
export function statusForRoomOwnerError(code: RoomOwnerErrorCode): number {
  switch (code) {
    case "invalid-input":
      return 400;
    case "not-found":
      return 404;
    case "read-only":
    case "conflict":
    case "unavailable":
      return 409;
  }
}

/**
 * Answers with the room owner's refusal, or with a `409 unavailable` for an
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
    code: "unavailable",
  });
}
