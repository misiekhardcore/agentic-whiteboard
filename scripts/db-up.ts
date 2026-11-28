#!/usr/bin/env node
/**
 * One command for the whole database story: write the stack's secrets, start
 * every service, then derive the app's values from what is running.
 *
 * The two phases are in this order for a reason. The stack needs its own
 * secrets before it boots, and its `.env` has to exist before Compose reads it;
 * the app's values cannot be written before the gateway and Postgres answer, or
 * the workspace env would point at nothing. `pnpm db:up` is this script, so the
 * order lives in one place instead of in a shell chain.
 */
import { spawnSync } from "node:child_process";

import {
  composePath,
  enforcePrivateChannels,
  ensureStackEnvironment,
  writeAppEnvironment,
} from "./stack-env";

ensureStackEnvironment({ force: process.argv.includes("--force") });

const compose = spawnSync("docker", ["compose", "-f", composePath, "up", "-d", "--wait"], {
  stdio: "inherit",
});

if (compose.error !== undefined) {
  console.error(`[stack] could not run docker compose: ${compose.error.message}`);
  process.exit(1);
}

if (compose.status !== 0) {
  console.error("[stack] the stack did not come up; see the compose output above");
  process.exit(compose.status ?? 1);
}

try {
  await writeAppEnvironment();
  // Tenant configuration, and the reason it is here rather than in the policies:
  // the seed restores the permissive default on every boot.
  await enforcePrivateChannels();
} catch (error) {
  console.error(`[stack] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

console.log(
  "[stack] next: `pnpm db:setup` applies the migrations, seed and policies; `pnpm dev` starts the apps",
);
