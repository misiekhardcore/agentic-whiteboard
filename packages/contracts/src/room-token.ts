import { createHmac, timingSafeEqual } from "node:crypto";

export type RoomAudience = "doc" | "canvas";

export type RoomPermission = "read" | "write";

export const ROOM_TOKEN_TTL_SECONDS = 60;

export type RoomTokenClaims = {
  userId: string;
  roomId: string;
  organizationId: string;
  permission: RoomPermission;
  readOnly: boolean;
  expiresAt: number;
};

const HEADER = { alg: "HS256", typ: "JWT" } as const;

function base64Url(value: string | Buffer): string {
  return Buffer.from(value)
    .toString("base64")
    .replace(/=+$/, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function signatureOf(header: string, body: string, secret: string): string {
  return base64Url(createHmac("sha256", secret).update(`${header}.${body}`).digest());
}

function splitToken(token: string): [string, string, string] | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  const [header, body, signature] = parts;
  if (!header || !body || !signature) return null;

  return [header, body, signature];
}

function signatureMatches(expected: string, actual: string): boolean {
  const expectedBytes = Buffer.from(expected);
  const actualBytes = Buffer.from(actual);

  return expectedBytes.length === actualBytes.length && timingSafeEqual(expectedBytes, actualBytes);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readJsonObject(value: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64").toString("utf8"));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isRoomPermission(value: unknown): value is RoomPermission {
  return value === "read" || value === "write";
}

export function mintRoomToken({
  audience,
  userId,
  roomId,
  organizationId,
  permission,
  readOnly,
  secret,
  now = Date.now(),
  ttlSeconds = ROOM_TOKEN_TTL_SECONDS,
}: {
  audience: RoomAudience;
  userId: string;
  roomId: string;
  organizationId: string;
  permission: RoomPermission;
  readOnly: boolean;
  secret: string;
  now?: number;
  ttlSeconds?: number;
}): string {
  const issuedAt = Math.floor(now / 1000);
  const header = base64Url(JSON.stringify(HEADER));
  const body = base64Url(
    JSON.stringify({
      aud: audience,
      sub: userId,
      roomId,
      organizationId,
      permission,
      readOnly,
      iat: issuedAt,
      exp: issuedAt + ttlSeconds,
    }),
  );

  return `${header}.${body}.${signatureOf(header, body, secret)}`;
}

export function verifyRoomToken({
  token,
  audience,
  secret,
  now = Date.now(),
}: {
  token: string;
  audience: RoomAudience;
  secret: string;
  now?: number;
}): RoomTokenClaims | null {
  const parts = splitToken(token);
  if (!parts) return null;

  const [header, body, signature] = parts;
  if (!signatureMatches(signatureOf(header, body, secret), signature)) return null;

  const payload = readJsonObject(body);
  if (!payload) return null;

  if (payload.aud !== audience) return null;

  const nowSeconds = Math.floor(now / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= nowSeconds) return null;

  const { sub, roomId, organizationId, permission, readOnly } = payload;
  if (typeof sub !== "string" || sub.length === 0) return null;
  if (typeof roomId !== "string" || roomId.length === 0) return null;
  if (typeof organizationId !== "string" || organizationId.length === 0) return null;
  if (!isRoomPermission(permission)) return null;
  if (typeof readOnly !== "boolean") return null;

  return {
    userId: sub,
    roomId,
    organizationId,
    permission,
    readOnly,
    expiresAt: payload.exp,
  };
}
