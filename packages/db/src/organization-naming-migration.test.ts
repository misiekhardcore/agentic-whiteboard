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

async function namingMigration(): Promise<{ before: string[]; target: string }> {
  const files = (await readdir(migrationsFolder)).filter((name) => name.endsWith(".sql")).sort();
  const target = files.find((name) => name.startsWith("0023_"));
  if (target === undefined) throw new Error("the 0023 migration is missing");

  return { before: files.filter((name) => name < target), target };
}

it("renames tenant references to organization without losing data", async () => {
  const { before, target } = await namingMigration();
  const client = testClient();

  await apply(client, before);
  await client.exec(`
    insert into "user" (id, name, email) values ('user-ada', 'Ada', 'ada@example.com');
    insert into organization (id, name, slug) values ('org-1', 'Shared', 'shared');
    insert into member (id, organization_id, user_id, role) values
      ('member-ada', 'org-1', 'user-ada', 'owner');
    insert into model_config
      (org_id, provider, model_name, key_ciphertext, key_mask, updated_by_user_id)
    values ('org-1', 'openai', 'gpt-test', 'cipher', 'mask', 'user-ada');
    insert into workspace (id, account_id, name, doc_room_id) values
      ('ws-1', 'org-1', 'Launch', 'room-1');
    insert into workspace_activity (id, account_id, workspace_id, kind) values
      ('act-1', 'org-1', 'ws-1', 'CREATED');
    insert into media (id, uploaded_by_user_id, account_id, content_type, byte_size, storage_key)
    values ('media-1', 'user-ada', 'org-1', 'image/png', 12, 'key-1');
    insert into agent_run
      (id, conversation_id, message_id, workspace_id, account_id, member_id,
       requested_by_user_id, model_config_org_id)
    values
      ('run-1', 'thread-1', 'message-1', 'ws-1', 'org-1', 'member-ada',
       'user-ada', 'org-1');
  `);

  await apply(client, [target]);

  const workspace = await client.query<{ organization_id: string }>(
    "select organization_id from workspace where id = 'ws-1'",
  );
  expect(workspace.rows).toEqual([{ organization_id: "org-1" }]);

  const activity = await client.query<{ organization_id: string }>(
    "select organization_id from workspace_activity where id = 'act-1'",
  );
  expect(activity.rows).toEqual([{ organization_id: "org-1" }]);

  const media = await client.query<{ organization_id: string }>(
    "select organization_id from media where id = 'media-1'",
  );
  expect(media.rows).toEqual([{ organization_id: "org-1" }]);

  const modelConfig = await client.query<{ organization_id: string }>(
    "select organization_id from model_config",
  );
  expect(modelConfig.rows).toEqual([{ organization_id: "org-1" }]);

  const run = await client.query<{
    member_id: string;
    model_config_organization_id: string;
  }>("select member_id, model_config_organization_id from agent_run where id = 'run-1'");
  expect(run.rows).toEqual([{ member_id: "member-ada", model_config_organization_id: "org-1" }]);

  const removed = await client.query<{ table_name: string; column_name: string }>(`
    select table_name, column_name
      from information_schema.columns
     where
       (table_name = 'agent_run' and column_name = 'account_id')
       or (table_name in ('workspace', 'workspace_activity', 'media') and column_name = 'account_id')
       or (table_name = 'model_config' and column_name = 'org_id')
  `);
  expect(removed.rows).toEqual([]);

  const oldIndexes = await client.query<{ indexname: string }>(`
    select indexname
      from pg_indexes
     where indexname in (
       'workspace_account_id_idx',
       'workspace_activity_account_created_idx',
       'media_account_id_idx',
       'member_live_org_idx',
       'member_org_user_idx',
       'invitation_org_id_idx',
       'invitation_pending_org_email_idx'
     )
  `);
  expect(oldIndexes.rows).toEqual([]);

  const indexes = await client.query<{ indexname: string }>(`
    select indexname
      from pg_indexes
     where indexname in (
       'workspace_organization_id_idx',
       'workspace_activity_organization_created_idx',
       'media_organization_id_idx',
       'member_live_organization_idx',
       'member_organization_user_idx',
       'invitation_organization_id_idx',
       'invitation_pending_organization_email_idx'
     )
     order by indexname
  `);
  expect(indexes.rows.map((row) => row.indexname)).toEqual([
    "invitation_organization_id_idx",
    "invitation_pending_organization_email_idx",
    "media_organization_id_idx",
    "member_live_organization_idx",
    "member_organization_user_idx",
    "workspace_activity_organization_created_idx",
    "workspace_organization_id_idx",
  ]);
});
