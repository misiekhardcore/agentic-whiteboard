import type { Server } from "node:http";

import { createAdaptorServer } from "@hono/node-server";

import { createAgentApp } from "./app";
import { serviceSecret } from "./service/context";
import type { AgentServerOptions } from "./service/context";

export function createAgentServer(options: AgentServerOptions = {}): Server {
  const secret = serviceSecret(options);

  return createAdaptorServer({
    fetch: createAgentApp({ ...options, secret }).fetch,
  }) as Server;
}
