import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

/** Opens the v2 database. Only this package ever names a database client. */
export function createDatabase(url: string) {
  const pool = new Pool({ connectionString: url });
  return { database: drizzle(pool), pool };
}

/**
 * A pool to share, or a URL to open one for. The web app builds one handle and
 * passes it to every store, so one process owns one pool; scripts and tests that
 * own their connection still pass a URL.
 */
export type DatabaseSource = string | ReturnType<typeof createDatabase>;

export function resolveDatabase(source: DatabaseSource): ReturnType<typeof createDatabase> {
  return typeof source === "string" ? createDatabase(source) : source;
}
