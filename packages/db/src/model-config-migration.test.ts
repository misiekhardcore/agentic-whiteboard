import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, expect, it } from "vitest";

const clients: PGlite[] = [];

type Column = {
  column_name: string;
  data_type: string;
  is_nullable: string;
};

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

async function columnsOf(client: PGlite, table: string): Promise<Column[]> {
  const result = await client.query<Column>(
    "select column_name, data_type, is_nullable from information_schema.columns where table_name = $1 order by column_name",
    [table],
  );
  return result.rows;
}

async function migrated(): Promise<PGlite> {
  const client = new PGlite();
  clients.push(client);
  await migrate(drizzle(client), {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });
  return client;
}

it("adds model_config with the account as its only key", async () => {
  const client = await migrated();

  expect(await columnsOf(client, "model_config")).toEqual([
    { column_name: "account_id", data_type: "text", is_nullable: "NO" },
    { column_name: "base_url", data_type: "text", is_nullable: "YES" },
    { column_name: "key_ciphertext", data_type: "text", is_nullable: "NO" },
    { column_name: "key_mask", data_type: "text", is_nullable: "NO" },
    { column_name: "last_failed_at", data_type: "timestamp with time zone", is_nullable: "YES" },
    { column_name: "last_failure_reason", data_type: "text", is_nullable: "YES" },
    { column_name: "model_name", data_type: "text", is_nullable: "NO" },
    { column_name: "provider", data_type: "text", is_nullable: "NO" },
    { column_name: "updated_at", data_type: "timestamp with time zone", is_nullable: "NO" },
    { column_name: "updated_by_user_id", data_type: "text", is_nullable: "NO" },
  ]);

  const key = await client.query<{ column_name: string }>(
    "select kcu.column_name from information_schema.table_constraints tc join information_schema.key_column_usage kcu on kcu.constraint_name = tc.constraint_name where tc.table_name = 'model_config' and tc.constraint_type = 'PRIMARY KEY'",
  );
  expect(key.rows).toEqual([{ column_name: "account_id" }]);

  const references = await client.query(
    "select 1 from information_schema.table_constraints where table_name = 'model_config' and constraint_type = 'FOREIGN KEY'",
  );
  expect(references.rows).toEqual([]);
});

it("adds the model columns to agent_run as nullable text", async () => {
  const client = await migrated();

  const columns = (await columnsOf(client, "agent_run")).filter((column) =>
    column.column_name.startsWith("model_"),
  );
  expect(columns).toEqual([
    { column_name: "model_name", data_type: "text", is_nullable: "YES" },
    { column_name: "model_provider", data_type: "text", is_nullable: "YES" },
    { column_name: "model_source", data_type: "text", is_nullable: "YES" },
  ]);
});
