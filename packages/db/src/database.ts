import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

export function createDatabase(url: string) {
  const pool = new Pool({ connectionString: url });
  return { database: drizzle(pool), pool };
}

export type DatabaseSource = string | ReturnType<typeof createDatabase>;

export function resolveDatabase(source: DatabaseSource): ReturnType<typeof createDatabase> {
  return typeof source === "string" ? createDatabase(source) : source;
}
