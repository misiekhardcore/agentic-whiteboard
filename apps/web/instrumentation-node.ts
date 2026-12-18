import { resolve } from "node:path";

import { loadEnvironment } from "@v2/config/env";

import { webhookConfigurationWarning } from "./src/server/billing/webhook-listener";

loadEnvironment(resolve(process.cwd(), "../.."));
const warning = webhookConfigurationWarning(process.env);
if (warning !== null) console.warn(warning);
