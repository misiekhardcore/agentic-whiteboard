import { randomUUID } from "node:crypto";

import { createClient } from "redis";

export type RateLimitWindow = {
  action: string;
  key: string;
  limit: number;
  windowMs: number;
  now: number;
};

export type RateLimitOutcome = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export type RateLimitStore = {
  spend(window: RateLimitWindow): Promise<RateLimitOutcome>;
  close(): Promise<void>;
};

const socketTroubleIsReportedByTheFailingCommand = () => undefined;

function openClient(url: string) {
  const client = createClient({
    url,
    socket: {
      connectTimeout: 2_000,
      reconnectStrategy: (retries, cause) => (retries < 2 ? 100 : cause),
    },
  });
  client.on("error", socketTroubleIsReportedByTheFailingCommand);
  return client.connect();
}

export type RateLimitClient = Pick<Awaited<ReturnType<typeof openClient>>, "eval">;

const SPEND_SCRIPT = `
local cutoff = tonumber(ARGV[1]) - tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', cutoff)
local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[3]) then
  redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[2]))
  return { 0, oldest[2] or ARGV[1] }
end
redis.call('ZADD', KEYS[1], ARGV[1], ARGV[4])
redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[2]))
return { 1, 0 }
`;

function budgetName(action: string, key: string): string {
  return `rate-limit:${action}:${key}`;
}

function outcomeOf(reply: unknown, window: RateLimitWindow): RateLimitOutcome {
  const entries: readonly unknown[] = Array.isArray(reply) ? reply : [];
  const allowed = entries[0];
  const oldest = entries[1];

  if (allowed === 1) return { allowed: true };

  const oldestMs = typeof oldest === "number" ? oldest : 0;

  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, Math.ceil((oldestMs + window.windowMs - window.now) / 1_000)),
  };
}

export function rateLimitStores(client: RateLimitClient): RateLimitStore {
  return {
    async spend(window) {
      const reply = await client.eval(SPEND_SCRIPT, {
        keys: [budgetName(window.action, window.key)],
        arguments: [
          String(window.now),
          String(window.windowMs),
          String(window.limit),
          `${window.now}:${randomUUID()}`,
        ],
      });

      return outcomeOf(reply, window);
    },

    async close() {},
  };
}

export function createRateLimitStore(url: string): RateLimitStore {
  let connection: ReturnType<typeof openClient> | null = null;

  const connect = (): ReturnType<typeof openClient> => {
    connection ??= openClient(url).catch((error: unknown) => {
      connection = null;
      throw error;
    });

    return connection;
  };

  return {
    async spend(window) {
      return rateLimitStores(await connect()).spend(window);
    },

    async close() {
      if (connection === null) return;
      const client = await connection.catch(() => null);
      connection = null;
      await client?.quit();
    },
  };
}
