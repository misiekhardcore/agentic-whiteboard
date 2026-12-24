import { createPrivateKey, sign } from "node:crypto";

export const REALTIME_TOKEN_TTL_SECONDS = 30 * 60;

export type RealtimeSession = {
  userId: string;
  organizationId: string;
};

export type RealtimeTokenConfig = {
  url: string;
  key: string;
  privateJwk: string;
};

export type RealtimeToken = {
  url: string;
  key: string;
  token: string;
  topics: string[];
};

export type RealtimeTokenResult = {
  status: number;
  body: RealtimeToken | null;
};

export function realtimeTopics({ userId, organizationId }: RealtimeSession): string[] {
  const topics = [`app:user:${userId}`];
  if (organizationId !== userId) topics.push(`app:org:${organizationId}`);
  return topics;
}

type SigningJwk = JsonWebKey & { kid?: string };

function isSigningJwk(value: unknown): value is SigningJwk {
  return (
    typeof value === "object" &&
    value !== null &&
    "kty" in value &&
    typeof value.kty === "string" &&
    "crv" in value &&
    typeof value.crv === "string" &&
    "x" in value &&
    typeof value.x === "string" &&
    "y" in value &&
    typeof value.y === "string"
  );
}

function signRealtimeToken(claims: Record<string, unknown>, privateJwk: SigningJwk): string {
  const header = Buffer.from(
    JSON.stringify({ alg: "ES256", typ: "JWT", kid: privateJwk.kid }),
  ).toString("base64url");
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = sign("sha256", Buffer.from(`${header}.${payload}`), {
    key: createPrivateKey({ key: privateJwk, format: "jwk" }),
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");

  return `${header}.${payload}.${signature}`;
}

export function realtimeTokenFor({
  session,
  config,
  now = Date.now(),
}: {
  session: RealtimeSession | null;
  config: RealtimeTokenConfig;
  now?: number;
}): RealtimeTokenResult {
  if (session === null) return { status: 401, body: null };
  if (config.privateJwk.trim() === "") return { status: 204, body: null };

  const issuedAt = Math.floor(now / 1000);

  try {
    const parsed: unknown = JSON.parse(config.privateJwk);
    if (!isSigningJwk(parsed)) return { status: 204, body: null };

    return {
      status: 200,
      body: {
        url: config.url,
        key: config.key,
        token: signRealtimeToken(
          {
            role: "authenticated",
            sub: session.userId,
            iat: issuedAt,
            exp: issuedAt + REALTIME_TOKEN_TTL_SECONDS,
            iss: "supabase",
          },
          parsed,
        ),
        topics: realtimeTopics(session),
      },
    };
  } catch {
    return { status: 204, body: null };
  }
}
