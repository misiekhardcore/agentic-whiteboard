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
    const privateJwk = JSON.parse(config.privateJwk) as SigningJwk;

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
          privateJwk,
        ),
        topics: realtimeTopics(session),
      },
    };
  } catch {
    return { status: 204, body: null };
  }
}
