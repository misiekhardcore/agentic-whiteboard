import { readFile, readdir } from "node:fs/promises";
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

it("moves the model configuration into the chat secret and drops the old table", async () => {
  const files = (await readdir(migrationsFolder)).filter((name) => name.endsWith(".sql")).sort();
  const target = files.find((name) => name.startsWith("0024_"));
  if (target === undefined) throw new Error("the 0024 migration is missing");
  const before = files.filter((name) => name < target);
  const client = testClient();

  await apply(client, before);
  await client.exec(`
    insert into "user" (id, name, email) values ('user-ada', 'Ada', 'ada@example.com');
    insert into organization (id, name, slug) values ('org-1', 'Orbit', 'orbit');
    insert into member (id, organization_id, user_id, role)
      values ('member-ada', 'org-1', 'user-ada', 'owner');
    insert into model_config
      (organization_id, provider, base_url, model_name, key_ciphertext, key_mask,
       updated_by_user_id, last_failure_reason)
    values
      ('org-1', 'openai', 'https://api.openai.com/v1', 'gpt-test', 'cipher', '••••1234',
       'user-ada', 'model-unauthorized');
    insert into agent_run
      (id, conversation_id, message_id, member_id, requested_by_user_id,
       model_config_organization_id)
    values ('run-1', 'thread-1', 'message-1', 'member-ada', 'user-ada', 'org-1');
  `);

  await apply(client, [target]);

  const secrets = await client.query<{
    organization_id: string;
    use_case: string;
    provider: string;
    base_url: string | null;
    model_name: string;
    key_ciphertext: string;
    key_mask: string;
    last_failure_reason: string | null;
  }>(
    "select organization_id, use_case, provider, base_url, model_name, key_ciphertext, key_mask, last_failure_reason from organization_secret",
  );

  expect(secrets.rows).toEqual([
    {
      organization_id: "org-1",
      use_case: "chat",
      provider: "openai",
      base_url: "https://api.openai.com/v1",
      model_name: "gpt-test",
      key_ciphertext: "cipher",
      key_mask: "••••1234",
      last_failure_reason: "model-unauthorized",
    },
  ]);

  const oldTable = await client.query<{ table_name: string }>(
    "select table_name from information_schema.tables where table_name = 'model_config'",
  );
  expect(oldTable.rows).toEqual([]);

  const removedColumns = await client.query<{ column_name: string }>(`
    select column_name
      from information_schema.columns
     where (table_name = 'agent_run' and column_name = 'model_config_organization_id')
        or (table_name = 'model_config' and column_name = 'organization_id')
  `);
  expect(removedColumns.rows).toEqual([]);
});
