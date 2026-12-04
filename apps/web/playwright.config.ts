import { fileURLToPath } from "node:url";

import { defineConfig, devices } from "@playwright/test";
import { loadEnvironment } from "@v2/config/env";

// Match the app: the root environment files supply local values, but variables
// already set (CI, or a one-off `DATABASE_URL=... pnpm test:e2e`) win.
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
// Sandboxes without Playwright's system libraries can point at any Chromium.
const chromiumExecutable = process.env.E2E_CHROMIUM_EXECUTABLE;
const skipWebServer = Boolean(process.env.E2E_SKIP_WEB_SERVER);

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
  // The e2e run signs up and signs in for real, so it needs the same auth
  // settings a deployment does; the value is a throwaway local secret.
  BETTER_AUTH_SECRET:
    process.env.BETTER_AUTH_SECRET ?? "e2e-only-better-auth-secret-0123456789abcdef",
  WEB_URL: baseURL,
  // The publication sink stands in for the gateway's broadcast endpoint, so a
  // capability that stops publishing fails here without a stack. The specs read
  // the same address, which is why it is exported rather than only set on the
  // web server.
  REALTIME_BROADCAST_URL: process.env.REALTIME_BROADCAST_URL ?? sinkUrl,
  // The panel talks to this app, and this app talks to the agent. The stub
  // answers the same stream shape with a deterministic canvas action, so the
  // board's apply path is exercised without a model or its credits.
  AGENT_URL: agentUrl,
};

process.env.REALTIME_BROADCAST_URL ??= sinkUrl;
// The canvas spec reads the room directly to prove what the board applied.
process.env.CANVAS_SERVICE_INTERNAL_URL ??= `http://127.0.0.1:${canvasPort}`;
process.env.CANVAS_SERVICE_SECRET ??= canvasSecret;

export default defineConfig({
  testDir: "./e2e",
  // The document room is shared state, so the specs run one at a time.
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
      ],
});
