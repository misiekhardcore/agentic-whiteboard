import { createPublicKey, verify } from "node:crypto";

import { keyPair } from "@v2/config/stack";
import { isRecord } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { realtimeTokenFor, realtimeTopics } from "./token";

const pair = keyPair();
const config = {
  url: "http://localhost:8000",
  key: "sb_publishable_browser",
  privateJwk: JSON.stringify(pair.privateJwk),
};

const now = Date.parse("2026-11-30T12:00:00.000Z");

function decode(part: string): Record<string, unknown> {
  const value: unknown = JSON.parse(Buffer.from(part, "base64url").toString());
  if (!isRecord(value)) throw new Error("The token part is not a JSON object.");
  return value;
}

describe("realtimeTopics", () => {
  it("gives a personal session the person's topic and the organization's topic", () => {
    expect(realtimeTopics({ userId: "user-1", organizationId: "user-1" })).toEqual([
      "app:user:user-1",
      "app:org:user-1",
    ]);
  });

  it("gives a shared organization session the person's topic and the organization's topic", () => {
    expect(realtimeTopics({ userId: "user-1", organizationId: "org-9" })).toEqual([
      "app:user:user-1",
      "app:org:org-9",
    ]);
  });
});

describe("realtimeTokenFor", () => {
  it("answers nothing for a request without a session", () => {
    expect(realtimeTokenFor({ session: null, config, now })).toEqual({
      status: 401,
      body: null,
    });
  });

  it("answers the stack URL, the browser key, a token and this session's topics", () => {
    const result = realtimeTokenFor({
      session: { userId: "user-1", organizationId: "org-9" },
      config,
      now,
    });

    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      url: "http://localhost:8000",
      key: "sb_publishable_browser",
      topics: ["app:user:user-1", "app:org:org-9"],
    });
  });

  it("signs an ES256 token the stack verifies, naming the person and the role", () => {
    const result = realtimeTokenFor({
      session: { userId: "user-1", organizationId: "user-1" },
      config,
      now,
    });
    if (result.body === null) throw new Error("expected a token");

    const [header = "", payload = "", signature = ""] = result.body.token.split(".");
    expect(decode(header)).toEqual({ alg: "ES256", typ: "JWT", kid: pair.kid });
    expect(decode(payload)).toMatchObject({ role: "authenticated", sub: "user-1" });
    expect(decode(payload).exp).toBe(Math.floor(now / 1000) + 30 * 60);

    expect(
      verify(
        "sha256",
        Buffer.from(`${header}.${payload}`),
        {
          key: createPublicKey({
            key: { kty: "EC", crv: "P-256", x: pair.publicJwk.x, y: pair.publicJwk.y },
            format: "jwk",
          }),
          dsaEncoding: "ieee-p1363",
        },
        Buffer.from(signature, "base64url"),
      ),
    ).toBe(true);
  });

  it("answers 204 when the stack has no signing key", () => {
    expect(
      realtimeTokenFor({
        session: { userId: "user-1", organizationId: "user-1" },
        config: { ...config, privateJwk: "" },
        now,
      }),
    ).toEqual({ status: 204, body: null });
  });
});
