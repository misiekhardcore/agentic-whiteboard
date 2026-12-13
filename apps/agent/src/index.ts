import { fileURLToPath } from "node:url";

import { loadEnvironment } from "@v2/config/env";
import { integer } from "@v2/config/env/read";

import { createAgentServer } from "./server";

loadEnvironment(fileURLToPath(new URL("../../../", import.meta.url)));

const port = integer(process.env, "AGENT_PORT", 3002, { min: 1, max: 65_535 });
const server = createAgentServer();

server.listen(port, "0.0.0.0", () => {
  console.log(`[agent] health listening on http://0.0.0.0:${port}/health`);
});
