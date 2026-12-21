import { createHmac, createPublicKey, verify } from "node:crypto";
import { parseEnv } from "node:util";

import { describe, expect, it } from "vitest";

import {
  appEnvFile,
  appEnvironment,
  es256Key,
  keyPair,
  mergeEnvironmentText,
  productionAppEnvironment,
  stackEnvironment,
  stackSecrets,
  type Jwk,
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
  ["SMTP_FROM", "WorkspAIce <no-reply@localhost>"],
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
    expect(merged).toContain('SMTP_FROM="WorkspAIce <no-reply@localhost>"');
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

  it("quotes a JSON value so the env loader reads it back as the same JSON", () => {
    const json = JSON.stringify({ kty: "EC", crv: "P-256", d: "a-private-value" });
    const written = mergeEnvironmentText("", [
      ["SUPABASE_JWT_PRIVATE_KEY", json],
      ["DATABASE_URL", "postgresql://postgres:postgres@127.0.0.1:54322/db"],
    ]);

    expect(written).toContain(`SUPABASE_JWT_PRIVATE_KEY='${json}'`);
    expect(parseEnv(written).SUPABASE_JWT_PRIVATE_KEY).toBe(json);
    expect(written).toContain(`DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54322/db"`);
  });

  it("updates a key written with export and keeps one blank line between blocks", () => {
    const merged = mergeEnvironmentText("export SUPABASE_URL=http://wrong\n", entries);

    expect(merged).toContain('SUPABASE_URL="http://127.0.0.1:8000"');
    expect(merged).not.toContain("http://wrong");
    expect(merged).not.toContain("\n\n\n");
  });
});

function decode(part: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(part, "base64url").toString()) as Record<string, unknown>;
}

function publicKeyOf(jwk: Jwk) {
  return createPublicKey({
    key: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
    format: "jwk",
  });
}

describe("keyPair", () => {
  it("draws an EC P-256 pair with a kid and a private half", () => {
    const pair = keyPair();

    expect(pair.kid.length).toBeGreaterThan(0);
    expect(pair.privateJwk).toMatchObject({ kty: "EC", crv: "P-256", alg: "ES256" });
    expect(pair.privateJwk.d).toBeDefined();
    expect(pair.publicJwk.d).toBeUndefined();
    expect(pair.publicJwk.x).toBe(pair.privateJwk.x);
  });

  it("draws a fresh pair each time it is asked", () => {
    expect(keyPair().kid).not.toBe(keyPair().kid);
  });
});

describe("es256Key", () => {
  const key = keyPair();

  it("signs an ES256 key the stack accepts, naming the role and the kid", () => {
    const token = es256Key("service_role", key);
    const [header = "", payload = "", signature = ""] = token.split(".");

    expect(decode(header)).toEqual({ alg: "ES256", typ: "JWT", kid: key.kid });
    expect(decode(payload)).toMatchObject({ role: "service_role", iss: "supabase" });
    expect(decode(payload).exp).toBeGreaterThan(Date.now() / 1000 + 60 * 60 * 24 * 365);
    expect(
      verify(
        "sha256",
        Buffer.from(`${header}.${payload}`),
        { key: publicKeyOf(key.publicJwk), dsaEncoding: "ieee-p1363" },
        Buffer.from(signature, "base64url"),
      ),
    ).toBe(true);
  });

  it("is issued in the past, which the verifiers require", () => {
    const [, payload = ""] = es256Key("anon", key).split(".");

    expect(decode(payload).iat).toBeLessThanOrEqual(Date.now() / 1000);
  });

  it("signs different roles differently, and another pair cannot verify it", () => {
    expect(es256Key("anon", key)).not.toBe(es256Key("service_role", key));

    const [header = "", payload = "", signature = ""] = es256Key("anon", key).split(".");
    expect(
      verify(
        "sha256",
        Buffer.from(`${header}.${payload}`),
        { key: publicKeyOf(keyPair().publicJwk), dsaEncoding: "ieee-p1363" },
        Buffer.from(signature, "base64url"),
      ),
    ).toBe(false);
  });
});

describe("stackSecrets", () => {
  it("shapes the values the stack refuses to boot without", () => {
    const secrets = stackSecrets();

    expect(secrets.realtimeEncKey).toHaveLength(16);
    expect(secrets.secretKeyBase.length).toBeGreaterThanOrEqual(64);
    expect(secrets.dashboardPassword.length).toBeGreaterThanOrEqual(16);
    const internal = [
      secrets.realtimeApiSecret,
      secrets.realtimeMetricsSecret,
      secrets.storageJwtSecret,
      secrets.studioAuthJwtSecret,
    ];
    for (const secret of internal) expect(secret.length).toBeGreaterThanOrEqual(32);
    expect(new Set(internal).size).toBe(internal.length);
  });

  it("mints the two opaque keys in the platform's format", () => {
    const secrets = stackSecrets();

    expect(secrets.publishableKey).toMatch(/^sb_publishable_[A-Za-z0-9_-]{22}_[A-Za-z0-9_-]{8}$/);
    expect(secrets.secretKey).toMatch(/^sb_secret_[A-Za-z0-9_-]{22}_[A-Za-z0-9_-]{8}$/);
    expect(secrets.publishableKey).not.toBe(secrets.secretKey);
  });

  it("draws a fresh configuration each time it is asked", () => {
    expect(stackSecrets().signingKey.kid).not.toBe(stackSecrets().signingKey.kid);
    expect(stackSecrets().secretKey).not.toBe(stackSecrets().secretKey);
  });
});

describe("stackEnvironment", () => {
  const secrets = stackSecrets();
  const stack = Object.fromEntries(
    stackEnvironment({
      database: "agentic_whiteboard_v2",
      password: "postgres",
      exposedPort: "54322",
      redisPort: "63790",
      gatewayPort: "8000",
      secrets,
    }),
  );

  it("names the app database on 54322 behind the gateway on 8000", () => {
    expect(stack.POSTGRES_DB).toBe("agentic_whiteboard_v2");
    expect(stack.POSTGRES_PASSWORD).toBe("postgres");
    expect(stack.POSTGRES_EXPOSED_PORT).toBe("54322");
    expect(stack.REDIS_EXPOSED_PORT).toBe("63790");
    expect(stack.API_GW_HTTP_PORT).toBe("8000");
    expect(stack.SUPABASE_PUBLIC_URL).toBe("http://localhost:8000");
    expect(stack.REALTIME_DB_ENC_KEY).toBe(secrets.realtimeEncKey);
    expect(stack.SECRET_KEY_BASE).toBe(secrets.secretKeyBase);
    expect(stack.PGRST_DB_SCHEMAS).toBe("public");
    expect(stack.STUDIO_DEFAULT_PROJECT).toBe("agentic-whiteboard");
  });

  it("hands a client the opaque pair and nothing else", () => {
    expect(stack.SUPABASE_PUBLISHABLE_KEY).toBe(secrets.publishableKey);
    expect(stack.SUPABASE_SECRET_KEY).toBe(secrets.secretKey);
  });

  it("publishes the EC public key as the only key the services verify with", () => {
    const jwks = JSON.parse(stack.JWT_JWKS ?? "") as { keys: Array<Record<string, string>> };

    expect(jwks.keys).toHaveLength(1);
    expect(jwks.keys[0]).toMatchObject({
      kty: "EC",
      crv: "P-256",
      alg: "ES256",
      kid: secrets.signingKey.kid,
    });
    expect(jwks.keys[0]?.d).toBeUndefined();
    expect(jwks.keys.some((key) => key.kty === "oct")).toBe(false);
  });

  it("names the S3 bucket and the MinIO root credentials Storage signs in with", () => {
    expect(stack.GLOBAL_S3_BUCKET).toBe("media");
    expect(stack.MINIO_ROOT_USER).toBe(secrets.minioRootUser);
    expect(stack.MINIO_ROOT_PASSWORD).toBe(secrets.minioRootPassword);
    expect(secrets.minioRootUser.length).toBeGreaterThanOrEqual(16);
    expect(secrets.minioRootPassword.length).toBeGreaterThanOrEqual(32);
  });

  it("keeps the private half for the app, which mints the Realtime token", () => {
    const privateKey = JSON.parse(stack.JWT_PRIVATE_KEY ?? "") as Record<string, string>;

    expect(privateKey).toMatchObject({ kty: "EC", crv: "P-256", kid: secrets.signingKey.kid });
    expect(privateKey.d).toBeDefined();
  });

  it("carries the pre-signed ES256 keys the gateway translates the opaque keys into", () => {
    const [, anon] = (stack.ANON_KEY_ASYMMETRIC ?? "").split(".");
    const [serviceHeader = "", service = ""] = (stack.SERVICE_ROLE_KEY_ASYMMETRIC ?? "").split(".");

    expect(decode(anon ?? "")).toMatchObject({ role: "anon", iss: "supabase" });
    expect(decode(serviceHeader)).toMatchObject({ alg: "ES256", kid: secrets.signingKey.kid });
    expect(decode(service)).toMatchObject({ role: "service_role", iss: "supabase" });
  });

  it("keeps one internal secret per service that still boots with one", () => {
    expect(stack.REALTIME_API_SECRET).toBe(secrets.realtimeApiSecret);
    expect(stack.REALTIME_METRICS_SECRET).toBe(secrets.realtimeMetricsSecret);
    expect(stack.STORAGE_JWT_SECRET).toBe(secrets.storageJwtSecret);
    expect(stack.STUDIO_AUTH_JWT_SECRET).toBe(secrets.studioAuthJwtSecret);
  });

  it("mints the management token from the Realtime secret, never from a client key", () => {
    const token = stack.REALTIME_MANAGEMENT_TOKEN ?? "";
    const [header = "", payload = "", signature = ""] = token.split(".");

    expect(decode(header)).toMatchObject({ alg: "HS256" });
    expect(decode(payload)).toMatchObject({ role: "service_role" });
    expect(
      createHmac("sha256", secrets.realtimeApiSecret)
        .update(`${header}.${payload}`)
        .digest("base64url"),
    ).toBe(signature);
  });

  it("accepts the public origin a deployment serves the stack behind", () => {
    const deployed = Object.fromEntries(
      stackEnvironment({
        database: "agentic_whiteboard_v2",
        password: "secret",
        exposedPort: "54322",
        redisPort: "63790",
        gatewayPort: "8000",
        secrets,
        publicUrl: "https://workspaice.konopski.dev",
      }),
    );

    expect(deployed.SUPABASE_PUBLIC_URL).toBe("https://workspaice.konopski.dev");
  });
});

describe("appEnvFile", () => {
  it("writes the values where they win, never into a file that overrides them", () => {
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
    REDIS_EXPOSED_PORT: "63790",
    API_GW_HTTP_PORT: "8000",
    SUPABASE_PUBLIC_URL: "http://localhost:8000",
    SUPABASE_SECRET_KEY: "sb_secret_server",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_browser",
    JWT_PRIVATE_KEY: '{"kty":"EC","crv":"P-256","d":"private"}',
  };

  it("names the one connection string, the gateway and the keys the app reads", () => {
    const app = Object.fromEntries(appEnvironment(stack));

    expect(app.DATABASE_URL).toBe(
      "postgresql://postgres:postgres@127.0.0.1:54322/agentic_whiteboard_v2",
    );
    expect(app.REDIS_URL).toBe("redis://127.0.0.1:63790");
    expect(app.SUPABASE_URL).toBe("http://127.0.0.1:8000");
    expect(app.SUPABASE_SECRET_KEY).toBe("sb_secret_server");
    expect(app.SUPABASE_JWT_PRIVATE_KEY).toBe('{"kty":"EC","crv":"P-256","d":"private"}');
    expect(app.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).toBe("sb_publishable_browser");
    expect(app.NEXT_PUBLIC_SUPABASE_URL).toBe("http://localhost:8000");
    expect(app.MEDIA_STORAGE_URL).toBe("http://127.0.0.1:8000");
    expect(app.MEDIA_BUCKET).toBe("media");
    expect(app.SMTP_HOST).toBe("127.0.0.1");
    expect(app.SMTP_PORT).toBe("2500");
  });

  it("names the Redis port even for a stack env written before Redis existed", () => {
    const older = { ...stack };
    delete (older as Partial<typeof stack>).REDIS_EXPOSED_PORT;

    expect(Object.fromEntries(appEnvironment(older)).REDIS_URL).toBe("redis://127.0.0.1:63790");
  });

  it("keeps the browser-safe key apart from the server key", () => {
    const app = Object.fromEntries(appEnvironment(stack));

    expect(app.SUPABASE_SECRET_KEY).not.toBe(app.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
    expect(Object.keys(app).filter((name) => name.startsWith("NEXT_PUBLIC_"))).toEqual([
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    ]);
  });
});

describe("productionAppEnvironment", () => {
  const secretSeeds = stackSecrets();
  const deployedStack = Object.fromEntries(
    stackEnvironment({
      database: "agentic_whiteboard_v2",
      password: "a-production-password",
      exposedPort: "54322",
      redisPort: "63790",
      gatewayPort: "8000",
      secrets: secretSeeds,
      publicUrl: "https://workspaice.konopski.dev",
    }),
  );
  const app = Object.fromEntries(
    productionAppEnvironment({
      hostname: "workspaice.konopski.dev",
      stack: deployedStack,
      secrets: {
        betterAuthSecret: "better-auth-secret",
        agentServiceSecret: "agent-secret",
        docServiceSecret: "doc-secret",
        canvasServiceSecret: "canvas-secret",
        modelKeyKek: "model-key-kek",
      },
      extra: [["OPENROUTER_API_KEY", "provider-key"]],
    }),
  );

  it("points the browser at the public origin and the containers at the stack network", () => {
    expect(app.APP_HOSTNAME).toBe("workspaice.konopski.dev");
    expect(app.WEB_URL).toBe("https://workspaice.konopski.dev");
    expect(app.NEXT_PUBLIC_SUPABASE_URL).toBe("https://workspaice.konopski.dev");
    expect(app.SUPABASE_URL).toBe("http://api-gw:8000");
    expect(app.MEDIA_STORAGE_URL).toBe("http://api-gw:8000");
    expect(app.MEDIA_BUCKET).toBe("media");
    expect(app.DATABASE_URL).toBe(
      "postgresql://postgres:a-production-password@db:5432/agentic_whiteboard_v2",
    );
    expect(app.REDIS_URL).toBe("redis://redis:6379");
  });

  it("takes the stack keys and the fresh app secrets from its caller", () => {
    expect(app.SUPABASE_SECRET_KEY).toBe(secretSeeds.secretKey);
    expect(app.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).toBe(secretSeeds.publishableKey);
    expect(app.SUPABASE_JWT_PRIVATE_KEY).toBe(deployedStack.JWT_PRIVATE_KEY);
    expect(app.BETTER_AUTH_SECRET).toBe("better-auth-secret");
    expect(app.AGENT_SERVICE_SECRET).toBe("agent-secret");
    expect(app.DOC_SERVICE_SECRET).toBe("doc-secret");
    expect(app.CANVAS_SERVICE_SECRET).toBe("canvas-secret");
    expect(app.MODEL_KEY_KEK).toBe("model-key-kek");
    expect(app.OPENROUTER_API_KEY).toBe("provider-key");
  });
});
