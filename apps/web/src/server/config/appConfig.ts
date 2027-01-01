import { type Environment, optional, requiredAll } from "@v2/config/env/read";

export const REQUIRED_VARIABLES = [
  "DATABASE_URL",
  "REDIS_URL",
  "BETTER_AUTH_SECRET",
  "SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_JWT_PRIVATE_KEY",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "MEDIA_BUCKET",
] as const;

export type RequiredVariable = (typeof REQUIRED_VARIABLES)[number];

export type AppConfig = {
  databaseUrl: string;
  redisUrl: string;
  webUrl: string;
  authSecret: string;
  supabase: {
    url: string;
    secretKey: string;
    publishableKey: string;
    browserUrl: string;
    browserKey: string;
    jwtPrivateKey: string;
    realtimeUrl: string;
  };
  media: { storageUrl: string; bucket: string };
};

function missingMessage(missing: readonly string[]): string {
  return (
    `The app cannot start without ${missing.join(", ")}. ` +
    "`pnpm db:up` writes the stack values into `.env`; copy `.env.example` " +
    "to `.env` first if the file does not exist."
  );
}

export function readAppConfig(env: Environment = process.env): AppConfig {
  const required = requiredAll(env, REQUIRED_VARIABLES, missingMessage);
  const read = (name: RequiredVariable): string => required[name];
  const supabaseUrl = read("SUPABASE_URL");
  const publishableKey = read("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");

  return {
    databaseUrl: read("DATABASE_URL"),
    redisUrl: read("REDIS_URL"),
    webUrl: optional(env, "WEB_URL", "http://localhost:3000"),
    authSecret: read("BETTER_AUTH_SECRET"),
    supabase: {
      url: supabaseUrl,
      secretKey: read("SUPABASE_SECRET_KEY"),
      publishableKey,
      browserUrl: read("NEXT_PUBLIC_SUPABASE_URL"),
      browserKey: publishableKey,
      jwtPrivateKey: read("SUPABASE_JWT_PRIVATE_KEY"),
      realtimeUrl: optional(env, "REALTIME_BROADCAST_URL", supabaseUrl),
    },
    media: {
      storageUrl: optional(env, "MEDIA_STORAGE_URL", supabaseUrl),
      bucket: read("MEDIA_BUCKET"),
    },
  };
}
