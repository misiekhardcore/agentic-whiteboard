/**
 * The configuration the app reads, and the variables it cannot start without.
 *
 * The check runs once, when the server boots (`src/instrumentation.ts`), so a
 * deployment that forgot a stack value says which one on the first request
 * instead of failing at the first upload or the first broadcast.
 *
 * Optional settings are not listed here: `WEB_URL` falls back to the local
 * origin and `MEDIA_STORAGE_URL` to the gateway, which is where the stack
 * serves Storage from anyway.
 */
export const REQUIRED_VARIABLES = [
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_JWT_PRIVATE_KEY",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "MEDIA_BUCKET",
] as const;

export type AppConfig = {
  databaseUrl: string;
  webUrl: string;
  authSecret: string;
  supabase: {
    /** The gateway, as the server dials it. */
    url: string;
    /** Server-side only: bypasses row-level security. */
    secretKey: string;
    /** The key the app may hand to a browser. */
    publishableKey: string;
    /** The gateway as a browser dials it. */
    browserUrl: string;
    browserKey: string;
    /** The EC private key the app signs Realtime tokens with; server-only. */
    jwtPrivateKey: string;
    /**
     * Where the server posts change broadcasts. It is the gateway unless a
     * deployment or the e2e run points it elsewhere; the browser still dials
     * `browserUrl`.
     */
    realtimeUrl: string;
  };
  media: { storageUrl: string; bucket: string };
};

function value(env: Record<string, string | undefined>, name: string): string | undefined {
  const raw = env[name]?.trim();
  return raw === undefined || raw.length === 0 ? undefined : raw;
}

export function readAppConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const missing = REQUIRED_VARIABLES.filter((name) => value(env, name) === undefined);

  if (missing.length > 0) {
    throw new Error(
      `The app cannot start without ${missing.join(", ")}. ` +
        "`pnpm db:up` writes the stack values into `.env`; copy `.env.example` " +
        "to `.env` first if the file does not exist.",
    );
  }

  // Non-empty by the check above; the fallback only lets the type say so.
  const read = (name: string): string => value(env, name) ?? "";
  const supabaseUrl = read("SUPABASE_URL");
  const publishableKey = read("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");

  return {
    databaseUrl: read("DATABASE_URL"),
    webUrl: value(env, "WEB_URL") ?? "http://localhost:3000",
    authSecret: read("BETTER_AUTH_SECRET"),
    supabase: {
      url: supabaseUrl,
      secretKey: read("SUPABASE_SECRET_KEY"),
      publishableKey,
      browserUrl: read("NEXT_PUBLIC_SUPABASE_URL"),
      browserKey: publishableKey,
      jwtPrivateKey: read("SUPABASE_JWT_PRIVATE_KEY"),
      realtimeUrl: value(env, "REALTIME_BROADCAST_URL") ?? supabaseUrl,
    },
    media: {
      storageUrl: value(env, "MEDIA_STORAGE_URL") ?? supabaseUrl,
      bucket: read("MEDIA_BUCKET"),
    },
  };
}
