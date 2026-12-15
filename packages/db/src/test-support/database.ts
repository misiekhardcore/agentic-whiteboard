import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach } from "vitest";

export type TestDatabase = ReturnType<typeof drizzle>;

export const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

const open: PGlite[] = [];

afterEach(async () => {
  await Promise.all(open.splice(0).map((client) => client.close()));
});

export function testClient(): PGlite {
  const client = new PGlite({ extensions: { vector } });
  open.push(client);
  return client;
}

export async function migrateTestDatabase(client: PGlite): Promise<TestDatabase> {
  const database = drizzle(client);
  await migrate(database, { migrationsFolder });
  return database;
}

export async function testDatabase(): Promise<{ client: PGlite; database: TestDatabase }> {
  const client = testClient();
  const database = await migrateTestDatabase(client);
  return { client, database };
}
