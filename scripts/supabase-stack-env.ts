#!/usr/bin/env node
import { ensureStackEnvironment, writeAppEnvironment } from "./stack-env";

ensureStackEnvironment({ force: process.argv.includes("--force") });

try {
  await writeAppEnvironment();
} catch (error) {
  console.error(`[stack] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
