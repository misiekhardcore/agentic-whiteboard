import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import type { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

import { migrationsFolder, testClient } from "./test-support/database";

async function statements(file: string): Promise<string[]> {
  const sql = await readFile(join(migrationsFolder, file), "utf8");
  return sql
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}

async function apply(client: PGlite, files: string[]): Promise<void> {
  for (const file of files) {
    for (const statement of await statements(file)) {
      await client.exec(statement);
    }
  }
}

it("creates the append-only llm_usage_event table with its two usage indexes", async () => {
  const files = (await readdir(migrationsFolder)).filter((name) => name.endsWith(".sql")).sort();
  const target = files.find((name) => name.startsWith("0026_"));
  if (target === undefined) throw new Error("the 0026 migration is missing");
  const before = files.filter((name) => name < target);
  const client = testClient();

  await apply(client, before);
  await apply(client, [target]);

  const columns = await client.query<{ column_name: string }>(
    `select column_name from information_schema.columns where table_name = 'llm_usage_event'`,
  );
  expect(columns.rows.map((row) => row.column_name).sort()).toEqual(
    [
      "cached_tokens",
      "conversation_id",
      "created_at",
      "error_reason",
      "id",
      "input_tokens",
      "latency_ms",
      "member_id",
      "message_id",
      "model",
      "model_source",
      "organization_id",
      "output_tokens",
      "provider",
      "run_id",
      "status",
      "use_case",
    ].sort(),
  );

  const indexes = await client.query<{ indexname: string }>(
    `select indexname from pg_indexes where tablename = 'llm_usage_event'`,
  );
  expect(indexes.rows.map((row) => row.indexname)).toEqual(
    expect.arrayContaining([
      "llm_usage_event_organization_created_idx",
      "llm_usage_event_organization_model_created_idx",
    ]),
  );
});
