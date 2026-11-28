import {
  createHmac,
  createPrivateKey,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  sign,
} from "node:crypto";

/**
 * The values a fresh self-hosted stack needs, and the app values derived from
 * them.
 *
 * Everything here is derived rather than copied: one EC P-256 pair signs every
 * token the stack verifies, the opaque `sb_` keys are what clients actually
 * hold, and the app's connection string is built from the stack's database name
 * and exposed port. `pnpm db:up` runs `scripts/db-up.ts`, which is the only
 * caller that touches disk.
 *
 * There is no `JWT_SECRET`, `ANON_KEY` or `SERVICE_ROLE_KEY` here. The only
 * symmetric secrets are the internal ones a service still needs at boot, and
 * they are distinct values nothing outside the stack ever sees.
 */

export type EnvironmentEntry = [name: string, value: string];

/** An EC P-256 key pair, with the `kid` both halves carry. */
export type SigningKey = {
  kid: string;
  privateJwk: Jwk;
  publicJwk: Jwk;
};

export type Jwk = {
  kty: "EC";
  crv: string;
  x: string;
  y: string;
  /** The private half; absent from the public key. */
  d?: string;
  kid: string;
  alg: "ES256";
  use: "sig";
  key_ops: Array<"sign" | "verify">;
};

export type StackSecrets = {
  signingKey: SigningKey;
  publishableKey: string;
  secretKey: string;
  /** Realtime's tenant secret, which its management API also verifies. */
  realtimeApiSecret: string;
  realtimeMetricsSecret: string;
  /** Storage signs its URL tokens with this, and keeps its HS256 fallback. */
  storageJwtSecret: string;
  /** Studio refuses to boot without one, and shows it under JWT settings. */
  studioAuthJwtSecret: string;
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
  "# Stack values written by `pnpm db:up` (scripts/stack-env.ts).\n" +
  "# The stack itself lives in supabase/.env; edit it there.";

/** Realtime refuses any other length for its encryption key. */
const REALTIME_ENC_KEY_BYTES = 8;
/** Realtime refuses to boot with fewer than 64 characters. */
const SECRET_KEY_BASE_BYTES = 48;
/** The floor Storage and Studio accept for their internal secret. */
const INTERNAL_SECRET_BYTES = 32;

/**
 * The app values `pnpm db:up` used to write, which nothing reads any more.
 * Dropping them keeps a regenerated `.env` from carrying a key that looks
 * current and is not.
 */
export const LEGACY_APP_VARIABLES = [
  "JWT_SECRET",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SERVICE_ROLE_KEY",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
] as const;

/**
 * A value for a `.env` line. `parseEnv` reads single quotes literally and does
 * not unescape `\"` inside double quotes, so a JSON value - the app's signing key
 * - has to be single-quoted or it comes back as invalid JSON.
 */
function quote(value: string): string {
  if (value.includes("'")) return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
  if (/["\\]/.test(value)) return `'${value}'`;

  return `"${value}"`;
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

/** Removes the lines for the named keys, and leaves every other line as it was. */
export function dropEnvironmentKeys(text: string, names: readonly string[]): string {
  const drop = new Set(names);
  const lines = text.split("\n").filter((line) => {
    const name = keyOf(line);
    return name === undefined || !drop.has(name);
  });

  return lines.join("\n");
}

/**
 * A fresh EC P-256 pair. The private half exists only in `supabase/.env` and
 * the app's workspace env, which is what lets the app mint a Realtime token
 * without any shared secret the browser could forge.
 */
export function keyPair(): SigningKey {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  // Node's `JsonWebKey` type is global (lib.dom), which this workspace does not
  // load; the exported members are all this needs to read.
  const jwk = privateKey.export({ format: "jwk" }) as {
    x?: string;
    y?: string;
    d?: string;
  };
  const kid = randomUUID();
  const base = { kty: "EC" as const, crv: "P-256", x: jwk.x ?? "", y: jwk.y ?? "" };

  return {
    kid,
    privateJwk: { ...base, d: jwk.d, kid, alg: "ES256", use: "sig", key_ops: ["sign"] },
    publicJwk: { ...base, kid, alg: "ES256", use: "sig", key_ops: ["verify"] },
  };
}

/**
 * An ES256 key: the generation every service in the stack verifies. `role` is
 * the Postgres role the key acts as, and the `kid` is what lets a verifier pick
 * the right key out of the JWKS.
 *
 * Minted once, when the stack's env is created, and then kept, so `iat` stays
 * behind every later request and `exp` never arrives.
 */
export function es256Key(role: string, key: SigningKey): string {
  return signEs256(
    {
      role,
      iss: "supabase",
      iat: Math.floor(Date.now() / 1000) - ISSUED_SLACK_SECONDS,
      exp: FAR_FUTURE,
    },
    key.privateJwk,
  );
}

/**
 * Signs arbitrary claims with the stack's EC key. The app uses the same shape
 * for the per-session token it hands a browser, and the `kid` comes from the key
 * so the verifier can pick it out of the JWKS.
 */
export function signEs256(claims: Record<string, unknown>, privateJwk: Jwk): string {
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
 * An HS256 token signed with an internal secret. Only Realtime's management API
 * and metrics endpoints still take one; no client is given the secret, so the
 * token is stack-internal like the container's own credentials.
 */
export function hs256Key(role: string, secret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      role,
      iss: "supabase",
      iat: Math.floor(Date.now() / 1000) - ISSUED_SLACK_SECONDS,
      exp: FAR_FUTURE,
    }),
  ).toString("base64url");
  const signature = createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");

  return `${header}.${payload}.${signature}`;
}

/**
 * The opaque key format the platform uses: a prefix, 22 random characters and
 * an 8-character checksum over the pair. Self-hosting does not verify the
 * checksum - the gateway matches the whole value - but the shape is what every
 * Supabase client and doc expects.
 */
export function opaqueKey(prefix: string): string {
  const random = randomBytes(17).toString("base64url").slice(0, 22);
  const intermediate = `${prefix}${random}`;
  const checksum = createHmac("sha256", "supabase-self-hosted")
    .update(intermediate)
    .digest("base64url")
    .slice(0, 8);

  return `${intermediate}_${checksum}`;
}

/**
 * A complete set of throwaway secrets. They are generated once, when
 * `supabase/.env` is created, and then left alone so the stack keeps the keys
 * it was initialised with.
 */
export function stackSecrets(): StackSecrets {
  return {
    signingKey: keyPair(),
    publishableKey: opaqueKey("sb_publishable_"),
    secretKey: opaqueKey("sb_secret_"),
    realtimeApiSecret: randomBytes(INTERNAL_SECRET_BYTES).toString("base64url"),
    realtimeMetricsSecret: randomBytes(INTERNAL_SECRET_BYTES).toString("base64url"),
    storageJwtSecret: randomBytes(INTERNAL_SECRET_BYTES).toString("base64url"),
    studioAuthJwtSecret: randomBytes(INTERNAL_SECRET_BYTES).toString("base64url"),
    realtimeEncKey: randomBytes(REALTIME_ENC_KEY_BYTES).toString("hex"),
    secretKeyBase: randomBytes(SECRET_KEY_BASE_BYTES).toString("base64url"),
    metaCryptoKey: randomBytes(32).toString("base64url"),
    s3AccessKeyId: randomBytes(10).toString("hex"),
    s3AccessKeySecret: randomBytes(24).toString("base64url"),
    dashboardPassword: randomBytes(18).toString("base64url"),
  };
}

/** The public half as a JWKS, the form PostgREST, Realtime and Storage verify against. */
function verificationJwks(key: SigningKey): string {
  return JSON.stringify({ keys: [key.publicJwk] });
}

/**
 * The stack's own environment: what `supabase/.env` holds and every service in
 * the compose file reads. It is not the app's environment - the app only ever
 * learns the gateway URL, the opaque keys, and the private half it signs
 * Realtime tokens with, through `appEnvironment`.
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
    // What every verifier reads: one EC public key, and no `oct` entry, so an
    // HS256 token has nothing that would verify it.
    ["JWT_JWKS", verificationJwks(secrets.signingKey)],
    // The app's half. Server-only, and the reason the app can mint a token
    // without any shared secret.
    ["JWT_PRIVATE_KEY", JSON.stringify(secrets.signingKey.privateJwk)],
    ["API_GW_HTTP_PORT", gatewayPort],
    ["SUPABASE_PUBLIC_URL", `http://localhost:${gatewayPort}`],
    ["DASHBOARD_USERNAME", "supabase"],
    ["DASHBOARD_PASSWORD", secrets.dashboardPassword],
    // What clients hold. The gateway is the only component that ever sees them.
    ["SUPABASE_PUBLISHABLE_KEY", secrets.publishableKey],
    ["SUPABASE_SECRET_KEY", secrets.secretKey],
    // What the gateway translates those into for the services behind it.
    ["ANON_KEY_ASYMMETRIC", es256Key("anon", secrets.signingKey)],
    ["SERVICE_ROLE_KEY_ASYMMETRIC", es256Key("service_role", secrets.signingKey)],
    // Internal boot secrets. They stay symmetric because the services verify or
    // sign with them locally; no API client is ever given one.
    ["REALTIME_API_SECRET", secrets.realtimeApiSecret],
    ["REALTIME_METRICS_SECRET", secrets.realtimeMetricsSecret],
    ["STORAGE_JWT_SECRET", secrets.storageJwtSecret],
    ["STUDIO_AUTH_JWT_SECRET", secrets.studioAuthJwtSecret],
    // Realtime's management API and health check take an HS256 token, and the
    // tenant row verifies against `API_JWT_SECRET`. Deriving the token keeps
    // `db:up` and the container health check working without a client key.
    ["REALTIME_MANAGEMENT_TOKEN", hs256Key("service_role", secrets.realtimeApiSecret)],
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
 * gateway URL, one opaque key per side (the server one never leaves the server),
 * the private half that signs Realtime tokens, and the storage and mail
 * addresses the app needs.
 */
export function appEnvironment(stack: Record<string, string>): EnvironmentEntry[] {
  const gatewayUrl = `http://127.0.0.1:${stack.API_GW_HTTP_PORT}`;

  return [
    [
      "DATABASE_URL",
      `postgresql://postgres:${stack.POSTGRES_PASSWORD}@127.0.0.1:${stack.POSTGRES_EXPOSED_PORT}/${stack.POSTGRES_DB}`,
    ],
    ["SUPABASE_URL", gatewayUrl],
    ["SUPABASE_SECRET_KEY", stack.SUPABASE_SECRET_KEY as string],
    ["SUPABASE_JWT_PRIVATE_KEY", stack.JWT_PRIVATE_KEY as string],
    ["NEXT_PUBLIC_SUPABASE_URL", stack.SUPABASE_PUBLIC_URL as string],
    ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", stack.SUPABASE_PUBLISHABLE_KEY as string],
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
