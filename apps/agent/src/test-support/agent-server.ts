import type { Server } from "node:http";

import { afterEach } from "vitest";

import { createAgentServer } from "../server";
import type { AgentServerOptions } from "../service/context";

const servers: Server[] = [];

export const CHANNEL_SECRET = "test-agent-channel-secret";

function closeServer(server: Server): Promise<void> {
  return new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
}

export function trackServer(server: Server): void {
  servers.push(server);
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map(closeServer));
});

export function call(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, {
    ...init,
    headers: { authorization: `Bearer ${CHANNEL_SECRET}`, ...(init.headers ?? {}) },
  });
}

export async function withServer<T>(run: (url: string) => Promise<T>): Promise<T>;
export async function withServer<T>(
  options: AgentServerOptions,
  run: (url: string) => Promise<T>,
): Promise<T>;
export async function withServer<T>(
  optionsOrRun: AgentServerOptions | ((url: string) => Promise<T>),
  maybeRun?: (url: string) => Promise<T>,
): Promise<T> {
  const options = typeof optionsOrRun === "function" ? {} : optionsOrRun;
  const run = typeof optionsOrRun === "function" ? optionsOrRun : maybeRun;
  if (run === undefined) throw new Error("withServer needs a callback");

  const server = createAgentServer({ secret: CHANNEL_SECRET, ...options });
  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("The test server did not bind a TCP port");
  }

  return run(`http://127.0.0.1:${address.port}`);
}
