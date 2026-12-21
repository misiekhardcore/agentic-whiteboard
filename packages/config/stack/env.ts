import {
  createHmac,
  createPrivateKey,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  sign,
} from "node:crypto";

export type EnvironmentEntry = [name: string, value: string];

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
  realtimeApiSecret: string;
  realtimeMetricsSecret: string;
  storageJwtSecret: string;
  studioAuthJwtSecret: string;
  realtimeEncKey: string;
  secretKeyBase: string;
  metaCryptoKey: string;
  s3AccessKeyId: string;
  s3AccessKeySecret: string;
  minioRootUser: string;
  minioRootPassword: string;
  dashboardPassword: string;
};

export type StackEnvironmentOptions = {
  database: string;
  password: string;
  exposedPort: string;
  redisPort: string;
  gatewayPort: string;
  secrets: StackSecrets;
  publicUrl?: string;
};

export type ProductionAppSecrets = {
  betterAuthSecret: string;
  agentServiceSecret: string;
  docServiceSecret: string;
  canvasServiceSecret: string;
  modelKeyKek: string;
};

export type ProductionAppEnvironmentOptions = {
  hostname: string;
  stack: Record<string, string>;
  secrets: ProductionAppSecrets;
  extra?: EnvironmentEntry[];
};

const FAR_FUTURE = 4_102_444_800;

const ISSUED_SLACK_SECONDS = 60;

const APP_HEADER =
  "# Stack values written by `pnpm db:up` (scripts/stack-env.ts).\n" +
  "# The stack itself lives in supabase/.env; edit it there.";

const REALTIME_ENC_KEY_BYTES = 8;
const SECRET_KEY_BASE_BYTES = 48;
const INTERNAL_SECRET_BYTES = 32;

function quote(value: string): string {
  if (value.includes("'")) return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
  if (/["\\]/.test(value)) return `'${value}'`;

  return `"${value}"`;
}

function keyOf(line: string): string | undefined {
  const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
  return match?.[1];
}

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

export function keyPair(): SigningKey {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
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

export function opaqueKey(prefix: string): string {
  const random = randomBytes(17).toString("base64url").slice(0, 22);
  const intermediate = `${prefix}${random}`;
  const checksum = createHmac("sha256", "supabase-self-hosted")
    .update(intermediate)
    .digest("base64url")
    .slice(0, 8);

  return `${intermediate}_${checksum}`;
}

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
    minioRootUser: randomBytes(10).toString("hex"),
    minioRootPassword: randomBytes(24).toString("base64url"),
    dashboardPassword: randomBytes(18).toString("base64url"),
  };
}

function verificationJwks(key: SigningKey): string {
  return JSON.stringify({ keys: [key.publicJwk] });
}

export function stackEnvironment({
  database,
  password,
  exposedPort,
  redisPort,
  gatewayPort,
  secrets,
  publicUrl,
}: StackEnvironmentOptions): EnvironmentEntry[] {
  return [
    ["POSTGRES_HOST", "db"],
    ["POSTGRES_PORT", "5432"],
    ["POSTGRES_EXPOSED_PORT", exposedPort],
    ["REDIS_EXPOSED_PORT", redisPort],
    ["POSTGRES_DB", database],
    ["POSTGRES_PASSWORD", password],
    ["JWT_EXPIRY", "3600"],
    ["JWT_JWKS", verificationJwks(secrets.signingKey)],
    ["JWT_PRIVATE_KEY", JSON.stringify(secrets.signingKey.privateJwk)],
    ["API_GW_HTTP_PORT", gatewayPort],
    ["SUPABASE_PUBLIC_URL", publicUrl ?? `http://localhost:${gatewayPort}`],
    ["DASHBOARD_USERNAME", "supabase"],
    ["DASHBOARD_PASSWORD", secrets.dashboardPassword],
    ["SUPABASE_PUBLISHABLE_KEY", secrets.publishableKey],
    ["SUPABASE_SECRET_KEY", secrets.secretKey],
    ["ANON_KEY_ASYMMETRIC", es256Key("anon", secrets.signingKey)],
    ["SERVICE_ROLE_KEY_ASYMMETRIC", es256Key("service_role", secrets.signingKey)],
    ["REALTIME_API_SECRET", secrets.realtimeApiSecret],
    ["REALTIME_METRICS_SECRET", secrets.realtimeMetricsSecret],
    ["STORAGE_JWT_SECRET", secrets.storageJwtSecret],
    ["STUDIO_AUTH_JWT_SECRET", secrets.studioAuthJwtSecret],
    ["REALTIME_MANAGEMENT_TOKEN", hs256Key("service_role", secrets.realtimeApiSecret)],
    ["PG_META_CRYPTO_KEY", secrets.metaCryptoKey],
    ["PGRST_DB_SCHEMAS", "public"],
    ["PGRST_DB_MAX_ROWS", "1000"],
    ["PGRST_DB_EXTRA_SEARCH_PATH", "public"],
    ["STUDIO_DEFAULT_ORGANIZATION", "WorkspAIce"],
    ["STUDIO_DEFAULT_PROJECT", "agentic-whiteboard"],
    ["REALTIME_DB_ENC_KEY", secrets.realtimeEncKey],
    ["SECRET_KEY_BASE", secrets.secretKeyBase],
    ["GLOBAL_S3_BUCKET", "media"],
    ["MINIO_ROOT_USER", secrets.minioRootUser],
    ["MINIO_ROOT_PASSWORD", secrets.minioRootPassword],
    ["STORAGE_TENANT_ID", "stub"],
    ["REGION", "local"],
    ["S3_PROTOCOL_ACCESS_KEY_ID", secrets.s3AccessKeyId],
    ["S3_PROTOCOL_ACCESS_KEY_SECRET", secrets.s3AccessKeySecret],
    ["IMGPROXY_AUTO_WEBP", "true"],
  ];
}

export function appEnvFile(names: readonly string[]): ".env.local" | ".env" {
  return names.includes(".env.local") ? ".env.local" : ".env";
}

export function appEnvironment(stack: Record<string, string>): EnvironmentEntry[] {
  const gatewayUrl = `http://127.0.0.1:${stack.API_GW_HTTP_PORT}`;

  return [
    [
      "DATABASE_URL",
      `postgresql://postgres:${stack.POSTGRES_PASSWORD}@127.0.0.1:${stack.POSTGRES_EXPOSED_PORT}/${stack.POSTGRES_DB}`,
    ],
    ["REDIS_URL", `redis://127.0.0.1:${stack.REDIS_EXPOSED_PORT ?? STACK_REDIS_PORT}`],
    ["SUPABASE_URL", gatewayUrl],
    ["SUPABASE_SECRET_KEY", stack.SUPABASE_SECRET_KEY as string],
    ["SUPABASE_JWT_PRIVATE_KEY", stack.JWT_PRIVATE_KEY as string],
    ["NEXT_PUBLIC_SUPABASE_URL", stack.SUPABASE_PUBLIC_URL as string],
    ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", stack.SUPABASE_PUBLISHABLE_KEY as string],
    ["MEDIA_STORAGE_URL", gatewayUrl],
    ["MEDIA_BUCKET", "media"],
    ["SMTP_HOST", "127.0.0.1"],
    ["SMTP_PORT", "2500"],
    ["SMTP_FROM", "WorkspAIce <no-reply@localhost>"],
  ];
}

export function productionAppEnvironment({
  hostname,
  stack,
  secrets,
  extra = [],
}: ProductionAppEnvironmentOptions): EnvironmentEntry[] {
  const origin = `https://${hostname}`;
  const gateway = "http://api-gw:8000";

  return [
    ["APP_HOSTNAME", hostname],
    ["WEB_URL", origin],
    ["BETTER_AUTH_URL", origin],
    ["BETTER_AUTH_SECRET", secrets.betterAuthSecret],
    [
      "DATABASE_URL",
      `postgresql://postgres:${stack.POSTGRES_PASSWORD as string}@db:5432/${stack.POSTGRES_DB as string}`,
    ],
    ["REDIS_URL", "redis://redis:6379"],
    ["SUPABASE_URL", gateway],
    ["SUPABASE_SECRET_KEY", stack.SUPABASE_SECRET_KEY as string],
    ["SUPABASE_JWT_PRIVATE_KEY", stack.JWT_PRIVATE_KEY as string],
    ["NEXT_PUBLIC_SUPABASE_URL", origin],
    ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", stack.SUPABASE_PUBLISHABLE_KEY as string],
    ["MEDIA_STORAGE_URL", gateway],
    ["MEDIA_BUCKET", "media"],
    ["AGENT_SERVICE_SECRET", secrets.agentServiceSecret],
    ["DOC_SERVICE_SECRET", secrets.docServiceSecret],
    ["CANVAS_SERVICE_SECRET", secrets.canvasServiceSecret],
    ["MODEL_KEY_KEK", secrets.modelKeyKek],
    ...extra,
  ];
}

export const STACK_POSTGRES_PORT = "54322";
export const STACK_REDIS_PORT = "63790";
export const STACK_GATEWAY_PORT = "8000";
export const STACK_DATABASE = "agentic_whiteboard_v2";
