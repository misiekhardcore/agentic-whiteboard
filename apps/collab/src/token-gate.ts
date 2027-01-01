import { verifyRoomToken } from "@v2/contracts";
import type { Outcome, RoomTokenClaims } from "@v2/contracts";

export type DocConnectionDecision = Outcome<{ claims: RoomTokenClaims }, { reason: string }>;

export function authorizeDocConnection({
  token,
  documentName,
  secret,
  now = Date.now(),
}: {
  token: string;
  documentName: string;
  secret: string;
  now?: number;
}): DocConnectionDecision {
  const claims = verifyRoomToken({ token, audience: "doc", secret, now });
  if (!claims) return { ok: false, reason: "That document token is not valid." };

  if (claims.roomId !== documentName) {
    return { ok: false, reason: "That document token is for another document." };
  }

  return { ok: true, claims };
}

export function connectionIsReadOnly(claims: RoomTokenClaims): boolean {
  return claims.readOnly || claims.permission !== "write";
}
