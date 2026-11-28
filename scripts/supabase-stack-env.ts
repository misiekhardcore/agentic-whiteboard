#!/usr/bin/env node
/**
 * Writes the stack's throwaway configuration, then the app values derived from
 * it.
 *
 *   pnpm db:env              # stack env (if missing) and the workspace .env
 *   pnpm db:env --force      # replace the stack's keys
 *
 * `pnpm db:up` starts the stack between the two phases; this command is for
 * rewriting the workspace values against a stack that is already running.
 */
import { ensureStackEnvironment, writeAppEnvironment } from "./stack-env";

ensureStackEnvironment({ force: process.argv.includes("--force") });

try {
  await writeAppEnvironment();
} catch (error) {
  console.error(`[stack] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
