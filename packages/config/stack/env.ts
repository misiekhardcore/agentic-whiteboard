import { createHmac, randomBytes } from "node:crypto";

/**
 * The values a fresh self-hosted stack needs, and the app values derived from
 * them.
 *
 * Everything here is derived rather than copied: the two legacy API keys are
 * signed with the generated `JWT_SECRET`, the app's connection string is built
 * from the stack's database name and exposed port, and the browser-safe key is
 * a separate value from the server key. `pnpm db:up` runs
 * `scripts/supabase-stack-env.ts`, which is the only caller that touches disk.
 */

export type EnvironmentEntry = [name: string, value: string];

export type StackSecrets = {
  jwtSecret: string;
  anonymousKey: string;
  serviceRoleKey: string;
  realtimeEncKey: string;
  secretKeyBase: string;
  metaCryptoKey: string;
  s3AccessKeyId: string;
  s3AccessKeySecret: string;
  dashboardPassword: string;
};

export type StackEnvironmentOptions = {
  database: string;
  password: string;
  exposedPort: string;
  gatewayPort: string;
  secrets: StackSecrets;
};

/** 2100-01-01: a development key that outlives the checkout. */
const FAR_FUTURE = 4_102_444_800;

/**
 * How far behind its mint the key's `iat` sits. The verifiers accept a token
 * issued at or before "now" and PostgREST refuses one issued later with 401
 * `PGRST303 "JWT issued at future"`, so the claim has to be behind the clock of
 * whatever container checks it. A minute of slack costs nothing on a
 * development key that never expires.
 */
const ISSUED_SLACK_SECONDS = 60;

const APP_HEADER =
  "# Stack values written by `pnpm db:up` (scripts/supabase-stack-env.ts).\n" +
  "# The stack itself lives in supabase/.env; edit it there.";

/** Realtime refuses any other length for its encryption key. */
const REALTIME_ENC_KEY_BYTES = 8;
/** Realtime refuses to boot with fewer than 64 characters. */
const SECRET_KEY_BASE_BYTES = 48;

function quote(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

function keyOf(line: string): string | undefined {
  const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
  return match?.[1];
}

/**
 * Rewrites the values it is given and returns the file otherwise untouched:
 * comments, blank lines and keys someone else owns survive verbatim, and a key
 * that is already there is replaced in place rather than appended twice.
 *
 * Running it twice over its own output changes nothing, so `pnpm db:up` can
 * regenerate on every start without turning the file into a diff.
 */
export function mergeEnvironmentText(text: string, entries: EnvironmentEntry[]): string {
  const lines = text.length === 0 ? [] : text.replace(/\n$/, "").split("\n");
  const pending = new Map(entries);
  const written: string[] = [];

  for (const line of lines) {
    const name = keyOf(line);

    if (name !== undefined && pending.has(name)) {
      written.push(`${name}=${quote(pending.get(name) as string)}`);
      pending.delete(name);
    } else {
      written.push(line);
    }
  }

  if (pending.size > 0) {
    if (written.length > 0 && written.at(-1) !== "") written.push("");
    written.push(APP_HEADER);

    for (const [name, value] of pending) written.push(`${name}=${quote(value)}`);
  }

  return `${written.join("\n")}\n`;
}

/**
 * A legacy HS256 key: the generation this stack is configured with, since
 * `pnpm db:up` mints no opaque `sb_` pair. `role` is the Postgres role the
 * gateway binds the request to.
 *
 * Minted once, when the stack's env is created, and then kept, so `iat` stays
 * behind every later request and `exp` never arrives.
 */
export function legacyApiKey(role: string, jwtSecret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      role,
      iss: "supabase",
      iat: Math.floor(Date.now() / 1000) - ISSUED_SLACK_SECONDS,
      exp: FAR_FUTURE,
    }),
  ).toString("base64url");
  const signature = createHmac("sha256", jwtSecret)
    .update(`${header}.${payload}`)
    .digest("base64url");

  return `${header}.${payload}.${signature}`;
}

/**
 * A complete set of throwaway secrets. They are generated once, when
 * `supabase/.env` is created, and then left alone so the stack keeps the keys
 * it was initialised with.
 */
export function stackSecrets(): StackSecrets {
  const jwtSecret = randomBytes(48).toString("base64url");

  return {
    jwtSecret,
    anonymousKey: legacyApiKey("anon", jwtSecret),
    serviceRoleKey: legacyApiKey("service_role", jwtSecret),
    realtimeEncKey: randomBytes(REALTIME_ENC_KEY_BYTES).toString("hex"),
    secretKeyBase: randomBytes(SECRET_KEY_BASE_BYTES).toString("base64url"),
    metaCryptoKey: randomBytes(32).toString("base64url"),
    s3AccessKeyId: randomBytes(10).toString("hex"),
    s3AccessKeySecret: randomBytes(24).toString("base64url"),
    dashboardPassword: randomBytes(18).toString("base64url"),
  };
}

/** The shared secret as a JWKS, the form PostgREST and Storage verify against. */
function symmetricJwks(jwtSecret: string): string {
  return JSON.stringify({
    keys: [
      {
        kty: "oct",
        kid: "legacy",
        alg: "HS256",
        k: Buffer.from(jwtSecret).toString("base64url"),
      },
    ],
  });
}

/**
 * The stack's own environment: what `supabase/.env` holds and every service in
 * the compose file reads. It is not the app's environment - the app only ever
 * learns the gateway URL and its keys, through `appEnvironment`.
 */
export function stackEnvironment({
  database,
  password,
  exposedPort,
  gatewayPort,
  secrets,
}: StackEnvironmentOptions): EnvironmentEntry[] {
  return [
    ["POSTGRES_HOST", "db"],
    ["POSTGRES_PORT", "5432"],
    ["POSTGRES_EXPOSED_PORT", exposedPort],
    ["POSTGRES_DB", database],
    ["POSTGRES_PASSWORD", password],
    ["JWT_EXPIRY", "3600"],
    ["JWT_SECRET", secrets.jwtSecret],
    // Storage verifies tokens through `JWT_JWKS` and falls back to an empty key
    // set when it is unset, which would reject every legacy key. Publishing the
    // shared secret as a symmetric JWK is what lets REST and Storage accept the
    // same tokens Realtime already accepts through `API_JWT_SECRET`.
    ["JWT_JWKS", symmetricJwks(secrets.jwtSecret)],
    ["API_GW_HTTP_PORT", gatewayPort],
    ["SUPABASE_PUBLIC_URL", `http://localhost:${gatewayPort}`],
    ["DASHBOARD_USERNAME", "supabase"],
    ["DASHBOARD_PASSWORD", secrets.dashboardPassword],
    ["ANON_KEY", secrets.anonymousKey],
    ["SERVICE_ROLE_KEY", secrets.serviceRoleKey],
    ["PG_META_CRYPTO_KEY", secrets.metaCryptoKey],
    // PostgREST serves one schema, and the app keeps every table in `public`.
    ["PGRST_DB_SCHEMAS", "public"],
    ["PGRST_DB_MAX_ROWS", "1000"],
    ["PGRST_DB_EXTRA_SEARCH_PATH", "public"],
    ["STUDIO_DEFAULT_ORGANIZATION", "Agentic Whiteboard"],
    ["STUDIO_DEFAULT_PROJECT", "agentic-whiteboard"],
    ["REALTIME_DB_ENC_KEY", secrets.realtimeEncKey],
    ["SECRET_KEY_BASE", secrets.secretKeyBase],
    ["GLOBAL_S3_BUCKET", "stub"],
    ["STORAGE_TENANT_ID", "stub"],
    ["REGION", "local"],
    ["S3_PROTOCOL_ACCESS_KEY_ID", secrets.s3AccessKeyId],
    ["S3_PROTOCOL_ACCESS_KEY_SECRET", secrets.s3AccessKeySecret],
    ["IMGPROXY_AUTO_WEBP", "true"],
  ];
}

/**
 * The file the app values belong in: the one that wins. Next reads
 * `.env.local` after `.env`, per variable, so a machine that keeps a personal
 * copy - typically one copied from `.env.example`, with the stack keys blank -
 * would shadow the generated values with empty strings if they were written to
 * `.env`.
 */
export function appEnvFile(names: readonly string[]): ".env.local" | ".env" {
  return names.includes(".env.local") ? ".env.local" : ".env";
}

/**
 * The app values the workspace env file carries: one connection string, the
 * gateway URL, the two key generations (the server one never leaves the server)
 * and the storage and mail addresses the app needs.
 */
export function appEnvironment(stack: Record<string, string>): EnvironmentEntry[] {
  const gatewayUrl = `http://127.0.0.1:${stack.API_GW_HTTP_PORT}`;

  return [
    [
      "DATABASE_URL",
      `postgresql://postgres:${stack.POSTGRES_PASSWORD}@127.0.0.1:${stack.POSTGRES_EXPOSED_PORT}/${stack.POSTGRES_DB}`,
    ],
    ["SUPABASE_URL", gatewayUrl],
    ["SUPABASE_SERVICE_ROLE_KEY", stack.SERVICE_ROLE_KEY as string],
    ["JWT_SECRET", stack.JWT_SECRET as string],
    ["NEXT_PUBLIC_SUPABASE_URL", stack.SUPABASE_PUBLIC_URL as string],
    ["NEXT_PUBLIC_SUPABASE_ANON_KEY", stack.ANON_KEY as string],
    ["MEDIA_STORAGE_URL", gatewayUrl],
    ["MEDIA_BUCKET", "media"],
    ["SMTP_HOST", "127.0.0.1"],
    ["SMTP_PORT", "2500"],
    ["SMTP_FROM", "Agentic Whiteboard <no-reply@localhost>"],
  ];
}

/** The port the stack publishes Postgres on; `pnpm db:up` waits on it. */
export const STACK_POSTGRES_PORT = "54322";
/** The port the gateway publishes everything else on. */
export const STACK_GATEWAY_PORT = "8000";
/** The one database the workspace knows about. */
export const STACK_DATABASE = "agentic_whiteboard_v2";
