import { and, asc, eq, lte, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { rateLimitAttempt } from "./schema";

export type RateLimitDatabase = NodePgDatabase<Record<string, never>>;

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

const ABANDONED_AFTER_MS = 24 * 60 * 60 * 1_000;

function lockName(action: string, key: string): string {
  return `rate-limit:${action}:${key}`;
}

export function rateLimitStores(database: RateLimitDatabase): RateLimitStore {
  return {
    async spend({ action, key, limit, windowMs, now }) {
      return database.transaction(async (transaction) => {
        await transaction.execute(
          sql`select pg_advisory_xact_lock(hashtext(${lockName(action, key)}))`,
        );

        await transaction
          .delete(rateLimitAttempt)
          .where(
            and(
              eq(rateLimitAttempt.action, action),
              eq(rateLimitAttempt.key, key),
              lte(rateLimitAttempt.at, new Date(now - windowMs)),
            ),
          );
        await transaction
          .delete(rateLimitAttempt)
          .where(lte(rateLimitAttempt.at, new Date(now - ABANDONED_AFTER_MS)));

        const recent = await transaction
          .select({ at: rateLimitAttempt.at })
          .from(rateLimitAttempt)
          .where(and(eq(rateLimitAttempt.action, action), eq(rateLimitAttempt.key, key)))
          .orderBy(asc(rateLimitAttempt.at));

        const oldest = recent.at(0)?.at.getTime() ?? now;
        if (recent.length >= limit) {
          return {
            allowed: false,
            retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - now) / 1_000)),
          };
        }

        await transaction.insert(rateLimitAttempt).values({ action, key, at: new Date(now) });

        return { allowed: true };
      });
    },

    async close() {},
  };
}

export function createRateLimitStore(source: DatabaseSource): RateLimitStore {
  const { database, pool } = resolveDatabase(source);
  const owned = typeof source === "string";

  return {
    ...rateLimitStores(database),
    close: async () => {
      if (owned) await pool.end();
    },
  };
}
