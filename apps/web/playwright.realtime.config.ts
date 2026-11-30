import { fileURLToPath } from "node:url";

import { defineConfig, devices } from "@playwright/test";
import { loadEnvironment } from "@v2/config/env";

import base from "./playwright.config";

loadEnvironment(fileURLToPath(new URL("../../", import.meta.url)));

// The delivery suite shares the stack `pnpm db:up` and `pnpm db:setup` start and
// starts no sink: delivery cannot be proven by the sink the default suite uses.
// The flag reaches the workers because they are forked after this module loads.
process.env.E2E_REALTIME = "1";

const webServer = (Array.isArray(base.webServer) ? base.webServer : [])
  .filter((server) => !server.command.includes("broadcast-sink"))
  .map((server) => {
    // The app posts to the real gateway here, not to a sink that is absent.
    const env = { ...server.env };
    delete env.REALTIME_BROADCAST_URL;
    return { ...server, env };
  });

export default defineConfig({
  ...base,
  testMatch: /realtime\.spec\.ts/,
  webServer,
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
