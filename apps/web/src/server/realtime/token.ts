import { createPrivateKey, sign } from "node:crypto";

/** Long enough to be useful, short enough that a removed member expires. */
export const REALTIME_TOKEN_TTL_SECONDS = 30 * 60;

export type RealtimeSession = {
  userId: string;
  accountId: string;
};

export type RealtimeTokenConfig = {
  /** The gateway as a browser dials it. */
  url: string;
  /** The browser-safe key. */
  key: string;
  /** The EC private half, server-only, from the stack's environment. */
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

/**
 * The topics this session may join, derived from the session and never from a
 * request body. A personal account's id is the person's, so it has one topic.
 */
export function realtimeTopics({ userId, accountId }: RealtimeSession): string[] {
  const topics = [`app:user:${userId}`];
  if (accountId !== userId) topics.push(`app:org:${accountId}`);
  return topics;
}

/** The EC private JWK the stack writes, with the `kid` its verifier selects. */
type SigningJwk = JsonWebKey & { kid?: string };

/**
 * Signs the claims the stack verifies. This is ES256 with the stack's EC key,
 * not HS256 with a shared secret: the stack carries one EC public key in its
 * JWKS and no symmetric key, so nothing else can mint a Realtime token.
 */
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

/**
 * The token route's answer: no session is a 401, a stack with no signing key is
 * a 204, and a session gets its URL, key, token and topics. A browser is told
 * its topics; it never asks for them.
 */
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
            // Better Auth ids are text; the policy compares this to the topic.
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
    // A malformed key is a stack problem, not a session one: answer as an
    // unconfigured stack so the browser falls back to focus refresh.
    return { status: 204, body: null };
  }
}
