#!/usr/bin/env node
import { spawn } from "node:child_process";

import { loadEnvironment } from "@v2/config/env";
import { required } from "@v2/config/env/read";

import { stripeListenArgs } from "../apps/web/src/server/billing/webhook-listener";

import { repositoryRoot } from "./stack-env";

loadEnvironment(repositoryRoot);

const webOrigin = required(
  process.env,
  "WEB_URL",
  "The WEB_URL environment variable is required to run the Stripe webhook listener. Please set it in your environment or in your .env file.",
);
const secretKey = required(
  process.env,
  "STRIPE_SECRET_KEY",
  "The STRIPE_SECRET_KEY environment variable is required to run the Stripe webhook listener. Please set it in your environment or in your .env file.",
);

const child = spawn("stripe", stripeListenArgs(webOrigin), {
  stdio: ["inherit", "pipe", "pipe"],
  env: { ...process.env, STRIPE_API_KEY: secretKey },
});

child.stdout?.on("data", (chunk: Buffer) => {
  const text = chunk.toString();
  process.stdout.write(text);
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
