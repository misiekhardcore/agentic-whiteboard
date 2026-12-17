import { fileURLToPath } from "node:url";

import { loadEnvironment } from "@v2/config/env";

import { webhookConfigurationWarning } from "./src/server/billing/webhook-listener";

export function register(): void {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  loadEnvironment(fileURLToPath(new URL("../../", import.meta.url)));
  const warning = webhookConfigurationWarning(process.env);
  if (warning !== null) console.warn(warning);
}
