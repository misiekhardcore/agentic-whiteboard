import { fileURLToPath } from "node:url";

import { defineConfig, devices } from "@playwright/test";
import { loadEnvironment } from "@v2/config/env";

import {
  E2E_PRICE_IDS,
  E2E_STRIPE_WEBHOOK_SECRET,
  E2E_UNCONFIGURED_WEB_PORT,
  E2E_UNCONFIGURED_WEB_URL,
} from "./e2e/billing-webhook";

loadEnvironment(fileURLToPath(new URL("../../", import.meta.url)));

const webPort = process.env.E2E_WEB_PORT ?? "3100";
const docPort = process.env.E2E_DOC_PORT ?? "3103";
const canvasPort = process.env.E2E_CANVAS_PORT ?? "3104";
const sinkPort = process.env.E2E_BROADCAST_SINK_PORT ?? "3300";
const agentPort = process.env.E2E_AGENT_PORT ?? "3200";
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${webPort}`;
const sinkUrl = `http://127.0.0.1:${sinkPort}`;
const agentUrl = `http://127.0.0.1:${agentPort}`;
const databaseUrl =
  process.env.DATABASE_URL ??
  "postgresql://postgres:postgres@localhost:54322/agentic_whiteboard_v2";
const documentSecret = process.env.DOC_SERVICE_SECRET ?? "development-only-document-secret";
const canvasSecret = process.env.CANVAS_SERVICE_SECRET ?? "development-only-canvas-secret";
const agentSecret = process.env.AGENT_SERVICE_SECRET ?? "development-only-agent-secret";
const mediaStorageUrl = process.env.MEDIA_STORAGE_URL ?? process.env.SUPABASE_URL ?? "";
const mediaBucket = process.env.MEDIA_BUCKET ?? "media";
const mediaServiceKey =
  process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "e2e-service-key";
const chromiumExecutable = process.env.E2E_CHROMIUM_EXECUTABLE;
const skipWebServer = Boolean(process.env.E2E_SKIP_WEB_SERVER);

process.env.REALTIME_BROADCAST_URL = sinkUrl;
process.env.CANVAS_SERVICE_INTERNAL_URL = `http://127.0.0.1:${canvasPort}`;
process.env.CANVAS_SERVICE_SECRET = canvasSecret;

const serviceEnv = {
  DATABASE_URL: databaseUrl,
  DOC_SERVICE_SECRET: documentSecret,
  DOC_SERVICE_URL: `ws://127.0.0.1:${docPort}`,
  DOC_SERVICE_INTERNAL_URL: `http://127.0.0.1:${docPort}`,
  DOC_PORT: docPort,
  CANVAS_PORT: canvasPort,
  CANVAS_SERVICE_SECRET: canvasSecret,
  CANVAS_SERVICE_URL: `ws://127.0.0.1:${canvasPort}`,
  CANVAS_SERVICE_INTERNAL_URL: `http://127.0.0.1:${canvasPort}`,
  CANVAS_SYNC_DATA_DIR: process.env.CANVAS_SYNC_DATA_DIR ?? ".canvas-e2e",
  BETTER_AUTH_SECRET:
    process.env.BETTER_AUTH_SECRET ?? "e2e-only-better-auth-secret-0123456789abcdef",
  WEB_URL: baseURL,
  REALTIME_BROADCAST_URL: sinkUrl,
  AGENT_URL: agentUrl,
  AGENT_SERVICE_SECRET: agentSecret,
  STRIPE_SECRET_KEY: "sk_test_e2e_webhook_only",
  STRIPE_WEBHOOK_SECRET: E2E_STRIPE_WEBHOOK_SECRET,
  STRIPE_PRICE_PRO: E2E_PRICE_IDS.pro,
  STRIPE_PRICE_TEAM: E2E_PRICE_IDS.team,
  STRIPE_PRICE_ENTERPRISE: E2E_PRICE_IDS.enterprise,
  MEDIA_STORAGE_URL: mediaStorageUrl,
  MEDIA_BUCKET: mediaBucket,
  SUPABASE_SECRET_KEY: mediaServiceKey,
};

const unconfiguredEnv = {
  ...serviceEnv,
  STRIPE_SECRET_KEY: "",
  NEXT_DIST_DIR: ".next/e2e-unconfigured",
};

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...(chromiumExecutable
      ? { launchOptions: { executablePath: chromiumExecutable, args: ["--no-sandbox"] } }
      : {}),
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: skipWebServer
    ? undefined
    : [
        {
          command: "../../node_modules/.bin/tsx e2e/agent-stub.ts",
          url: `${agentUrl}/health`,
          env: { ...serviceEnv, E2E_AGENT_PORT: agentPort },
          reuseExistingServer: false,
          timeout: 30_000,
        },
        {
          command: "node ../../scripts/broadcast-sink.mjs",
          url: `${sinkUrl}/health`,
          env: { BROADCAST_SINK_PORT: sinkPort },
          reuseExistingServer: false,
          timeout: 30_000,
        },
        {
          command: "pnpm --filter @v2/collab exec tsx src/index.ts",
          url: `http://127.0.0.1:${docPort}/health`,
          env: serviceEnv,
          reuseExistingServer: false,
          timeout: 120_000,
        },
        {
          command: `pnpm --filter @v2/web exec next dev --hostname 0.0.0.0 --port ${webPort}`,
          url: `${baseURL}/sign-in`,
          env: serviceEnv,
          reuseExistingServer: false,
          timeout: 180_000,
        },
        {
          command: `pnpm --filter @v2/web exec next dev --hostname 0.0.0.0 --port ${E2E_UNCONFIGURED_WEB_PORT}`,
          url: `${E2E_UNCONFIGURED_WEB_URL}/sign-in`,
          env: unconfiguredEnv,
          reuseExistingServer: false,
          timeout: 180_000,
        },
      ],
});
