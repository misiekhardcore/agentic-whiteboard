import { describe, expect, it, vi } from "vitest";

import { GET } from "./route";

const state = vi.hoisted<{ session: unknown; jwk: string; EC_JWK: string }>(() => {
  const EC_JWK = JSON.stringify({
    kty: "EC",
    crv: "P-256",
    x: "ZlKC0zjpWlVe1w90o7TMMAmdJFJbe_vvFRpnmXOi5eQ",
    y: "vR00QL7cW7XxKHSM47X_l7zKevns6hyxwQF955MAE70",
    d: "FL6IWWhFo4DucdSZpORdmpASWpOETqncFbVgwjwX0es",
    kid: "k1",
  });
  return {
    session: null,
    jwk: EC_JWK,
    EC_JWK,
  };
});

vi.mock("@/src/server/identity/actor", () => ({
  requireActor: () => Promise.resolve(state.session),
}));

vi.mock("@/src/server/config/appConfig", () => ({
  readAppConfig: () => ({
    supabase: {
      browserUrl: "https://sb.example",
      browserKey: "anon-key",
      jwtPrivateKey: state.jwk,
    },
  }),
}));

const ada = {
  actor: { memberId: "m1", type: "user", userId: "user-ada", organizationId: "user-ada" },
  person: { name: "Ada", email: "ada@example.com", emailVerified: true },
  organization: { id: "user-ada", name: "Ada", personal: true },
  role: null,
};

describe("the realtime token route", () => {
  it("answers 401 when signed out", async () => {
    state.session = null;
    state.jwk = state.EC_JWK;
    const response = await GET(new Request("http://app.test/api/realtime/token"));
    expect(response.status).toBe(401);
  });

  it("answers 204 when no signing key is configured", async () => {
    state.session = ada;
    state.jwk = "   ";
    const response = await GET(new Request("http://app.test/api/realtime/token"));
    expect(response.status).toBe(204);
  });

  it("answers 204 when the signing key is malformed", async () => {
    state.session = ada;
    state.jwk = "{not json";
    const response = await GET(new Request("http://app.test/api/realtime/token"));
    expect(response.status).toBe(204);
  });

  it("answers 204 when the signing key is not a signing jwk", async () => {
    state.session = ada;
    state.jwk = JSON.stringify({ foo: "bar" });
    const response = await GET(new Request("http://app.test/api/realtime/token"));
    expect(response.status).toBe(204);
  });

  it("mints a token when signed in with a valid key", async () => {
    state.session = ada;
    state.jwk = state.EC_JWK;
    const response = await GET(new Request("http://app.test/api/realtime/token"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      url: string;
      key: string;
      token: string;
      topics: unknown[];
    };
    expect(body.url).toBe("https://sb.example");
    expect(body.key).toBe("anon-key");
    expect(typeof body.token).toBe("string");
    expect(Array.isArray(body.topics)).toBe(true);
  });
});
