import { describe, expect, it } from "vitest";

import { REQUIRED_VARIABLES, readAppConfig } from "./appConfig";

const complete: Record<string, string> = {
  DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:54322/agentic_whiteboard_v2",
  REDIS_URL: "redis://127.0.0.1:63790",
  BETTER_AUTH_SECRET: "a-session-secret",
  SUPABASE_URL: "http://127.0.0.1:8000",
  SUPABASE_SECRET_KEY: "sb_secret_server",
  SUPABASE_JWT_PRIVATE_KEY: '{"kty":"EC","crv":"P-256","d":"private"}',
  NEXT_PUBLIC_SUPABASE_URL: "http://localhost:8000",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_browser",
  MEDIA_BUCKET: "media",
};

describe("readAppConfig", () => {
  it("names the one variable it cannot start without, not the first upload that fails", () => {
    for (const name of REQUIRED_VARIABLES) {
      const env = { ...complete };
      delete env[name];

      expect(() => readAppConfig(env)).toThrow(new RegExp(`${name}\\b`));
    }
  });

  it("reports every missing variable at once, so one boot fixes them all", () => {
    expect(() => readAppConfig({})).toThrow(
      new RegExp(`DATABASE_URL[\\s\\S]*BETTER_AUTH_SECRET[\\s\\S]*SUPABASE_URL`),
    );
  });

  it("treats a blank or whitespace value as absent", () => {
    expect(() => readAppConfig({ ...complete, SUPABASE_URL: "   " })).toThrow(/SUPABASE_URL/);
    expect(() => readAppConfig({ ...complete, SUPABASE_JWT_PRIVATE_KEY: "" })).toThrow(
      /SUPABASE_JWT_PRIVATE_KEY/,
    );
  });

  it("carries every required value into the config, so a name added to the list without a read fails", () => {
    const sentinel = (name: string): string => `value-for-${name}`;
    const env = Object.fromEntries(REQUIRED_VARIABLES.map((name) => [name, sentinel(name)]));
    const config = JSON.stringify(readAppConfig(env));

    for (const name of REQUIRED_VARIABLES) {
      expect(config).toContain(sentinel(name));
    }
  });

  it("returns the gateway, both keys and the storage address the app serves from", () => {
    const config = readAppConfig(complete);

    expect(config.databaseUrl).toBe(complete.DATABASE_URL);
    expect(config.redisUrl).toBe("redis://127.0.0.1:63790");
    expect(config.supabase.url).toBe("http://127.0.0.1:8000");
    expect(config.supabase.secretKey).toBe("sb_secret_server");
    expect(config.supabase.publishableKey).toBe("sb_publishable_browser");
    expect(config.supabase.jwtPrivateKey).toBe(complete.SUPABASE_JWT_PRIVATE_KEY);
    expect(config.media.bucket).toBe("media");
  });

  it("points storage at the gateway unless a separate storage address is set", () => {
    expect(readAppConfig(complete).media.storageUrl).toBe("http://127.0.0.1:8000");

    expect(
      readAppConfig({ ...complete, MEDIA_STORAGE_URL: "http://127.0.0.1:9999" }).media.storageUrl,
    ).toBe("http://127.0.0.1:9999");
  });

  it("keeps the browser-safe key apart from the server key", () => {
    const config = readAppConfig(complete);

    expect(config.supabase.browserUrl).toBe("http://localhost:8000");
    expect(config.supabase.browserKey).toBe("sb_publishable_browser");
    expect(config.supabase.browserKey).not.toBe(config.supabase.secretKey);
  });
});
