#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { loadEnvironment } from "@v2/config/env";
import { envValue } from "@v2/config/env/read";
import { appEnvFile, mergeEnvironmentText } from "@v2/config/stack";

import {
  signingSecretFromListenOutput,
  stripeListenArgs,
} from "../apps/web/src/server/billing/webhook-listener";

import { repositoryRoot } from "./stack-env";

loadEnvironment(repositoryRoot);

const webOrigin = (envValue(process.env, "WEB_URL") ?? "http://localhost:3000").replace(/\/+$/, "");
const envName = appEnvFile(readdirSync(repositoryRoot));
const envPath = join(repositoryRoot, envName);
let envText = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
let handled = false;

const child = spawn("stripe", stripeListenArgs(webOrigin), {
  stdio: ["inherit", "pipe", "pipe"],
});

function writeSecret(secret: string): void {
  handled = true;
  const merged = mergeEnvironmentText(envText, [["STRIPE_WEBHOOK_SECRET", secret]]);

  if (merged === envText) {
    console.info(`[stripe] ${envName} already holds the listener's STRIPE_WEBHOOK_SECRET.`);
    return;
  }

  writeFileSync(envPath, merged);
  envText = merged;
  console.info(
    `[stripe] wrote STRIPE_WEBHOOK_SECRET to ${envName}. Restart \`pnpm dev\` so the web app reads it.`,
  );
}

let banner = "";

child.stdout?.on("data", (chunk: Buffer) => {
  const text = chunk.toString();
  process.stdout.write(text);

  if (handled) return;

  banner += text;
  if (banner.length > 8_000) banner = banner.slice(-4_000);

  const secret = signingSecretFromListenOutput(banner);
  if (secret !== null) writeSecret(secret);
});

child.stderr?.on("data", (chunk: Buffer) => process.stderr.write(chunk));

child.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "ENOENT") {
    console.error(
      "[stripe] the Stripe CLI (`stripe`) is not installed or not on PATH. See https://docs.stripe.com/cli/install",
    );
  } else {
    console.error(`[stripe] could not start the listener: ${error.message}`);
  }
  process.exitCode = 1;
});

child.on("exit", (code, signal) => {
  if (signal !== null) return;
  if (code !== 0) console.error(`[stripe] listener exited with code ${code}`);
  process.exitCode = code ?? 1;
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => child.kill(signal));
}
