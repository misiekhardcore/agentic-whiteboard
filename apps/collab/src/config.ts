import { hostname } from "node:os";
import { join } from "node:path";

import { type Environment, firstOf, integer, optional, required } from "@v2/config/env/read";

export type DocServiceConfig = {
  port: number;
  databaseUrl: string;
  secret: string;
  instanceId: string;
  leaseSeconds: number;
  realtime: { url: string; key: string };
};

export type CanvasServiceConfig = {
  port: number;
  secret: string;
  dataDir: string;
  instanceId: string;
  leaseSeconds: number;
};

const DEFAULT_PORT = 3003;
const DEFAULT_CANVAS_PORT = 3004;
const DEFAULT_LEASE_SECONDS = 30;
const MAX_PORT = 65_535;

export function resolveDocServiceConfig(env: Environment = process.env): DocServiceConfig {
  const databaseUrl = required(env, "DATABASE_URL", "it holds the document rooms.");
  const secret = required(
    env,
    "DOC_SERVICE_SECRET",
    "it signs connection tokens and authenticates the app's calls.",
  );

  const realtimeUrl = firstOf(env, ["REALTIME_BROADCAST_URL", "SUPABASE_URL"]);
  const realtimeKey = optional(env, "SUPABASE_SECRET_KEY", "");

  if (realtimeUrl === undefined) {
    throw new Error("REALTIME_BROADCAST_URL is required: it broadcasts document changes.");
  }
  if (realtimeKey === "") {
    throw new Error("SUPABASE_SECRET_KEY is required: it authenticates the broadcast.");
  }

  return {
    port: integer(env, "DOC_PORT", DEFAULT_PORT, { min: 1, max: MAX_PORT }),
    databaseUrl,
    secret,
    instanceId: optional(env, "DOC_INSTANCE_ID", `${hostname()}:${process.pid}`),
    leaseSeconds: integer(env, "DOC_LEASE_SECONDS", DEFAULT_LEASE_SECONDS, { min: 1 }),
    realtime: { url: realtimeUrl, key: realtimeKey },
  };
}

export function resolveCanvasServiceConfig(env: Environment = process.env): CanvasServiceConfig {
  const secret = required(env, "CANVAS_SERVICE_SECRET", "it signs connection tokens.");

  return {
    port: integer(env, "CANVAS_PORT", DEFAULT_CANVAS_PORT, { min: 1, max: MAX_PORT }),
    secret,
    dataDir: optional(env, "CANVAS_SYNC_DATA_DIR", join(process.cwd(), ".canvas-sync")),
    instanceId: optional(env, "CANVAS_INSTANCE_ID", `${hostname()}:${process.pid}`),
    leaseSeconds: integer(env, "CANVAS_LEASE_SECONDS", DEFAULT_LEASE_SECONDS, { min: 1 }),
  };
}
