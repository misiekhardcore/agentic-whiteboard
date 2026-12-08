#!/usr/bin/env node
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
  await enforcePrivateChannels();
} catch (error) {
  console.error(`[stack] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

console.log(
  "[stack] next: `pnpm db:setup` applies the migrations, seed and policies; `pnpm dev` starts the apps",
);
