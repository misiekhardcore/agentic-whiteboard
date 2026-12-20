#!/usr/bin/env node
import { spawnSync } from "node:child_process";

import {
  composePath,
  enforcePrivateChannels,
  ensureStackEnvironment,
  writeAppEnvironment,
} from "./stack-env";

function requestedServices(): string[] | undefined {
  const index = process.argv.findIndex(
    (argument) => argument === "--services" || argument.startsWith("--services="),
  );
  if (index === -1) return undefined;

  const argument = process.argv[index] as string;
  const value =
    argument === "--services"
      ? (process.argv[index + 1] ?? "")
      : argument.slice("--services=".length);
  const services = value
    .split(",")
    .map((service) => service.trim())
    .filter((service) => service.length > 0);

  if (services.length === 0) {
    console.error("[stack] --services needs at least one compose service, e.g. db,redis");
    process.exit(1);
  }

  return services;
}

ensureStackEnvironment({ force: process.argv.includes("--force") });

const services = requestedServices();
const compose = spawnSync(
  "docker",
  ["compose", "-f", composePath, "up", "-d", "--wait", ...(services === undefined ? [] : services)],
  { stdio: "inherit" },
);

if (compose.error !== undefined) {
  console.error(`[stack] could not run docker compose: ${compose.error.message}`);
  process.exit(1);
}

if (compose.status !== 0) {
  console.error("[stack] the stack did not come up; see the compose output above");
  process.exit(compose.status ?? 1);
}

try {
  await writeAppEnvironment({ dataOnly: services !== undefined });
  if (services === undefined) await enforcePrivateChannels();
} catch (error) {
  console.error(`[stack] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

console.log(
  services === undefined
    ? "[stack] next: `pnpm db:setup` applies the migrations, seed and policies; `pnpm dev` starts the apps"
    : `[stack] started ${services.join(", ")} only; ` +
        "the database suite migrates its own template, so no db:setup is needed",
);
