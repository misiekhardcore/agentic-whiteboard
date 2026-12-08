import { fileURLToPath } from "node:url";

import { defineConfig, devices } from "@playwright/test";
import { loadEnvironment } from "@v2/config/env";

import base from "./playwright.config";

loadEnvironment(fileURLToPath(new URL("../../", import.meta.url)));

process.env.E2E_REALTIME = "1";

const webServer = (Array.isArray(base.webServer) ? base.webServer : [])
  .filter((server) => !server.command.includes("broadcast-sink"))
  .map((server) => {
    return { ...server, env: { ...server.env, REALTIME_BROADCAST_URL: "" } };
  });

export default defineConfig({
  ...base,
  testMatch: /realtime\.spec\.ts/,
  webServer,
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
