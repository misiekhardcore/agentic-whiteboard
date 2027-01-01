import type { ServerResponse } from "node:http";

import { RoomOwnerError } from "@v2/contracts";
import type { RoomOwnerErrorCode } from "@v2/contracts";

import { sendJson } from "./json";

export function statusForRoomOwnerError(code: RoomOwnerErrorCode): 400 | 404 | 409 {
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
