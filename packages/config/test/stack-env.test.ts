import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  appEnvFile,
  appEnvironment,
  legacyApiKey,
  mergeEnvironmentText,
  stackEnvironment,
  stackSecrets,
} from "../stack/env";

const existing = [
  "# This machine's own copy.",
  'BETTER_AUTH_SECRET="a-personal-secret"',
  "DATABASE_URL=postgresql://postgres:postgres@localhost:5433/old",
  "",
  "UNRELATED=kept",
  'SMTP_FROM="Old sender <old@localhost>"',
  "",
].join("\n");

const entries: Array<[string, string]> = [
  ["DATABASE_URL", "postgresql://postgres:postgres@127.0.0.1:54322/agentic_whiteboard_v2"],
  ["SMTP_FROM", "Agentic Whiteboard <no-reply@localhost>"],
  ["SUPABASE_URL", "http://127.0.0.1:8000"],
];

describe("mergeEnvironmentText", () => {
  it("replaces the values it manages and leaves every other line alone", () => {
    const merged = mergeEnvironmentText(existing, entries);

    expect(merged).toContain("# This machine's own copy.");
    expect(merged).toContain('BETTER_AUTH_SECRET="a-personal-secret"');
    expect(merged).toContain("UNRELATED=kept");
    expect(merged).toContain(
      'DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54322/agentic_whiteboard_v2"',
    );
    expect(merged).toContain('SMTP_FROM="Agentic Whiteboard <no-reply@localhost>"');
    expect(merged).toContain('SUPABASE_URL="http://127.0.0.1:8000"');
    expect(merged).not.toContain("localhost:5433");
    expect(merged).not.toContain("Old sender");
  });

  it("appends a key once, under a header, and is idempotent", () => {
    const once = mergeEnvironmentText(existing, entries);
    const twice = mergeEnvironmentText(once, entries);

    expect(twice).toBe(once);
    expect(once.match(/^SUPABASE_URL=/gm)).toHaveLength(1);
    expect(once.match(/^# /gm)?.length).toBeGreaterThan(0);
    expect(once.endsWith("\n")).toBe(true);
  });

  it("writes one entry per key in the order it was given when the file is new", () => {
    const written = mergeEnvironmentText("", entries);

    expect(written.indexOf("DATABASE_URL=")).toBeLessThan(written.indexOf("SMTP_FROM="));
    expect(written.indexOf("SMTP_FROM=")).toBeLessThan(written.indexOf("SUPABASE_URL="));
    expect(written.startsWith("#")).toBe(true);
  });

  it("updates a key written with export and keeps one blank line between blocks", () => {
    const merged = mergeEnvironmentText("export SUPABASE_URL=http://wrong\n", entries);

    expect(merged).toContain('SUPABASE_URL="http://127.0.0.1:8000"');
    expect(merged).not.toContain("http://wrong");
    expect(merged).not.toContain("\n\n\n");
  });
});

/** Decodes a JWT part the way the stack's verifier reads it. */
function decode(part: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(part, "base64url").toString()) as Record<string, unknown>;
}

describe("legacyApiKey", () => {
  it("signs an HS256 key the stack accepts, naming the role it acts as", () => {
    const key = legacyApiKey("service_role", "a-shared-secret");
    const [header = "", payload = "", signature = ""] = key.split(".");

    expect(decode(header)).toEqual({ alg: "HS256", typ: "JWT" });
    expect(decode(payload)).toMatchObject({ role: "service_role", iss: "supabase" });
    expect(decode(payload).exp).toBeGreaterThan(Date.now() / 1000 + 60 * 60 * 24 * 365);
    expect(
      createHmac("sha256", "a-shared-secret").update(`${header}.${payload}`).digest("base64url"),
    ).toBe(signature);
  });

  it("is issued in the past, which the verifiers require", () => {
    // PostgREST refuses a token whose `iat` is ahead of its clock with
    // 401 PGRST303 "JWT issued at future". The stack mints its keys once and
    // keeps them, so `iat` has to sit behind the moment they are minted.
    const [, payload = ""] = legacyApiKey("anon", "a-shared-secret").split(".");

    expect(decode(payload).iat).toBeLessThanOrEqual(Date.now() / 1000);
  });

  it("signs different roles with different keys", () => {
    expect(legacyApiKey("anon", "shared")).not.toBe(legacyApiKey("service_role", "shared"));
  });
});

describe("stackSecrets", () => {
  it("shapes the values the stack refuses to boot without", () => {
    const secrets = stackSecrets();

    // Realtime refuses any other length, and fewer than 64 characters.
    expect(secrets.realtimeEncKey).toHaveLength(16);
    expect(secrets.secretKeyBase.length).toBeGreaterThanOrEqual(64);
    expect(secrets.jwtSecret.length).toBeGreaterThanOrEqual(32);
    expect(secrets.dashboardPassword.length).toBeGreaterThanOrEqual(16);
  });

  it("draws a fresh configuration each time it is asked", () => {
    expect(stackSecrets().jwtSecret).not.toBe(stackSecrets().jwtSecret);
  });
});

describe("stackEnvironment", () => {
  const secrets = {
    jwtSecret: "jwt-secret",
    anonymousKey: "anon-key",
    serviceRoleKey: "service-key",
    realtimeEncKey: "0123456789abcdef",
    secretKeyBase: "s".repeat(64),
    metaCryptoKey: "meta-crypto",
    s3AccessKeyId: "s3-id",
    s3AccessKeySecret: "s3-secret",
    dashboardPassword: "dashboard-password",
  };

  it("names the app database on 54322 behind the gateway on 8000", () => {
    const stack = Object.fromEntries(
      stackEnvironment({
        database: "agentic_whiteboard_v2",
        password: "postgres",
        exposedPort: "54322",
        gatewayPort: "8000",
        secrets,
      }),
    );

    expect(stack.POSTGRES_DB).toBe("agentic_whiteboard_v2");
    expect(stack.POSTGRES_PASSWORD).toBe("postgres");
    expect(stack.POSTGRES_EXPOSED_PORT).toBe("54322");
    expect(stack.API_GW_HTTP_PORT).toBe("8000");
    expect(stack.SUPABASE_PUBLIC_URL).toBe("http://localhost:8000");
    expect(stack.ANON_KEY).toBe("anon-key");
    expect(stack.SERVICE_ROLE_KEY).toBe("service-key");
    expect(stack.JWT_SECRET).toBe("jwt-secret");
    expect(stack.REALTIME_DB_ENC_KEY).toBe("0123456789abcdef");
    expect(stack.SECRET_KEY_BASE).toBe("s".repeat(64));
    expect(stack.PGRST_DB_SCHEMAS).toBe("public");
    expect(stack.STUDIO_DEFAULT_PROJECT).toBe("agentic-whiteboard");
  });

  it("publishes the shared secret as a JWKS, so Storage verifies the legacy keys too", () => {
    const stack = Object.fromEntries(
      stackEnvironment({
        database: "agentic_whiteboard_v2",
        password: "postgres",
        exposedPort: "54322",
        gatewayPort: "8000",
        secrets,
      }),
    );
    const jwks = JSON.parse(stack.JWT_JWKS ?? "") as { keys: Array<Record<string, string>> };
    const oct = jwks.keys.find((key) => key.kty === "oct");

    // Storage verifies through `JWT_JWKS`, and falls back to an empty key set
    // when it is unset, so the legacy key has to be in there to be accepted.
    expect(oct).toBeDefined();
    expect(oct?.alg).toBe("HS256");
    expect(oct?.k).toBe(Buffer.from(secrets.jwtSecret).toString("base64url"));
  });
});

describe("appEnvFile", () => {
  it("writes the values where they win, never into a file that overrides them", () => {
    // Next reads `.env.local` after `.env`, per variable. A machine that keeps a
    // personal copy - typically one copied from `.env.example`, stack keys
    // blank - would otherwise shadow the generated values with empty strings.
    expect(appEnvFile([".env", ".env.local"])).toBe(".env.local");
    expect(appEnvFile([".env.local"])).toBe(".env.local");
    expect(appEnvFile([".env"])).toBe(".env");
    expect(appEnvFile([])).toBe(".env");
  });
});

describe("appEnvironment", () => {
  const stack = {
    POSTGRES_DB: "agentic_whiteboard_v2",
    POSTGRES_PASSWORD: "postgres",
    POSTGRES_EXPOSED_PORT: "54322",
    API_GW_HTTP_PORT: "8000",
    SUPABASE_PUBLIC_URL: "http://localhost:8000",
    SERVICE_ROLE_KEY: "service-key",
    ANON_KEY: "anon-key",
    JWT_SECRET: "jwt-secret",
  };

  it("names the one connection string, the gateway and both keys the app reads", () => {
    const app = Object.fromEntries(appEnvironment(stack));

    expect(app.DATABASE_URL).toBe(
      "postgresql://postgres:postgres@127.0.0.1:54322/agentic_whiteboard_v2",
    );
    expect(app.SUPABASE_URL).toBe("http://127.0.0.1:8000");
    expect(app.SUPABASE_SERVICE_ROLE_KEY).toBe("service-key");
    expect(app.JWT_SECRET).toBe("jwt-secret");
    expect(app.NEXT_PUBLIC_SUPABASE_ANON_KEY).toBe("anon-key");
    expect(app.NEXT_PUBLIC_SUPABASE_URL).toBe("http://localhost:8000");
    expect(app.MEDIA_STORAGE_URL).toBe("http://127.0.0.1:8000");
    expect(app.MEDIA_BUCKET).toBe("media");
    expect(app.SMTP_HOST).toBe("127.0.0.1");
    expect(app.SMTP_PORT).toBe("2500");
  });

  it("keeps the browser-safe key apart from the server key", () => {
    const app = Object.fromEntries(appEnvironment(stack));

    expect(app.SUPABASE_SERVICE_ROLE_KEY).not.toBe(app.NEXT_PUBLIC_SUPABASE_ANON_KEY);
    expect(Object.keys(app).filter((name) => name.startsWith("NEXT_PUBLIC_"))).toEqual([
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    ]);
  });
});
