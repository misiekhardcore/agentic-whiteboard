import { defineConfig, devices } from "@playwright/test";

import base from "./playwright.config";

const webServer = (Array.isArray(base.webServer) ? base.webServer : []).map((server) =>
  server.command.includes("agent-stub")
    ? { ...server, command: "../../node_modules/.bin/tsx e2e/agent-real.ts" }
    : server,
);

export default defineConfig({
  ...base,
  testMatch: /(usage-events|agent-flows)\.spec\.ts/,
  testIgnore: [],
  webServer,
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
