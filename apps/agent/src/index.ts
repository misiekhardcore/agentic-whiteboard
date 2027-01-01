import { fileURLToPath } from "node:url";

import { serve } from "@hono/node-server";
import { loadEnvironment } from "@v2/config/env";
import { integer } from "@v2/config/env/read";

import { createAgentApp } from "./app";
import { serviceSecret } from "./service/context";

loadEnvironment(fileURLToPath(new URL("../../../", import.meta.url)));

const port = integer(process.env, "AGENT_PORT", 3002, { min: 1, max: 65_535 });
const app = createAgentApp({ secret: serviceSecret() });

serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, () => {
  console.log(`[agent] health listening on http://0.0.0.0:${port}/health`);
});
