import type { UserActor } from "@v2/contracts";
import { createRemoteJWKSet, customFetch as joseCustomFetch, jwtVerify } from "jose";
import type { FetchImplementation } from "jose";

export type IdentityClaims = {
  sub: string;
  organizationId: string;
};

export type FetchLike = typeof globalThis.fetch;

const SIGNING_ALGORITHMS = ["EdDSA"] as const;

export function actorFromClaims(claims: Record<string, unknown>): UserActor | null {
  const userId = claims.sub;
  const organizationId = claims.organizationId;
  const memberId = claims.memberId;

  if (typeof userId !== "string" || userId.length === 0) return null;
  if (typeof organizationId !== "string" || organizationId.length === 0) return null;
  if (typeof memberId !== "string" || memberId.length === 0) return null;

  return { type: "user", userId, organizationId, memberId };
}

export type IdentityVerifier = {
  verify(token: string): Promise<UserActor | null>;
};

export function createIdentityVerifier({
  jwksUrl,
  fetch,
  issuer,
  audience,
}: {
  jwksUrl: string | URL;
  fetch?: FetchLike;
  issuer?: string;
  audience?: string;
}): IdentityVerifier {
  const keySet = createRemoteJWKSet(
    new URL(jwksUrl),
    fetch === undefined
      ? undefined
      : { [joseCustomFetch]: fetch as unknown as FetchImplementation },
  );

  return {
    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, keySet, {
          algorithms: [...SIGNING_ALGORITHMS],
          ...(issuer === undefined ? {} : { issuer }),
          ...(audience === undefined ? {} : { audience }),
        });

        return actorFromClaims(payload);
      } catch {
        return null;
      }
    },
  };
}
