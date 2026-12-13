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

export type RequiredVariable = (typeof REQUIRED_VARIABLES)[number];

type RequiredValues = Record<RequiredVariable, string>;

export type AppConfig = {
  databaseUrl: string;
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

function value(env: Record<string, string | undefined>, name: string): string | undefined {
  const raw = env[name]?.trim();
  return raw === undefined || raw.length === 0 ? undefined : raw;
}

function missingMessage(missing: readonly string[]): string {
  return (
    `The app cannot start without ${missing.join(", ")}. ` +
    "`pnpm db:up` writes the stack values into `.env`; copy `.env.example` " +
    "to `.env` first if the file does not exist."
  );
}

function requiredValue(env: Record<string, string | undefined>, name: RequiredVariable): string {
  const raw = value(env, name);

  if (raw === undefined) {
    throw new Error(missingMessage([name]));
  }

  return raw;
}

function requiredValues(env: Record<string, string | undefined>): RequiredValues {
  const missing = REQUIRED_VARIABLES.filter((name) => value(env, name) === undefined);

  if (missing.length > 0) {
    throw new Error(missingMessage(missing));
  }

  return Object.fromEntries(
    REQUIRED_VARIABLES.map((name) => [name, requiredValue(env, name)]),
  ) as RequiredValues;
}

export function readAppConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const required = requiredValues(env);
  const read = (name: RequiredVariable): string => required[name];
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
