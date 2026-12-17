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

async function threadMigration(): Promise<{ before: string[]; target: string }> {
  const files = (await readdir(migrationsFolder)).filter((name) => name.endsWith(".sql")).sort();
  const target = files.find((name) => name.startsWith("0022_"));
  if (target === undefined) throw new Error("the 0022 migration is missing");

  return { before: files.filter((name) => name < target), target };
}

it("links every chat thread and agent run to the matching membership", async () => {
  const { before, target } = await threadMigration();
  const client = testClient();

  await apply(client, before);
  await client.exec(`
    insert into "user" (id, name, email) values
      ('user-ada', 'Ada', 'ada@example.com'),
      ('user-grace', 'Grace', 'grace@example.com');
    insert into organization (id, name, slug) values
      ('org-1', 'Shared', 'shared'),
      ('org-2', 'Other', 'other'),
      ('org-left', 'Left', 'left');
    insert into member (id, organization_id, user_id, role) values
      ('member-ada-org1', 'org-1', 'user-ada', 'owner'),
      ('member-ada-org2', 'org-2', 'user-ada', 'member');
    insert into workspace (id, account_id, name, doc_room_id) values
      ('ws-1', 'org-1', 'Launch', 'room-1');
    insert into chat_thread (id, user_id, account_id, workspace_id, title) values
      ('thread-org1', 'user-ada', 'org-1', 'ws-1', 'Shared work'),
      ('thread-org2', 'user-ada', 'org-2', null, 'Other work'),
      ('thread-personal', 'user-grace', 'user-grace', null, 'Personal work'),
      ('thread-departed', 'user-ada', 'org-left', null, 'Departed work');
    insert into agent_run
      (id, conversation_id, message_id, workspace_id, account_id, requested_by_user_id)
    values
      ('run-org1', 'thread-org1', 'm1', 'ws-1', 'org-1', 'user-ada'),
      ('run-org2', 'thread-org2', 'm2', null, 'org-2', 'user-ada'),
      ('run-personal', 'thread-personal', 'm3', null, 'user-grace', 'user-grace'),
      ('run-departed', 'thread-departed', 'm4', null, 'org-left', 'user-ada'),
      ('run-orphan', 'thread-orphan', 'm5', null, 'org-1', 'user-missing');
  `);

  await apply(client, [target]);

  const threads = await client.query<{ id: string; member_id: string }>(
    "select id, member_id from chat_thread order by id",
  );
  expect(threads.rows).toEqual([
    { id: "thread-departed", member_id: "member_revoked_org-left_user-ada" },
    { id: "thread-org1", member_id: "member-ada-org1" },
    { id: "thread-org2", member_id: "member-ada-org2" },
    { id: "thread-personal", member_id: "member_personal_user-grace" },
  ]);

  const runs = await client.query<{ id: string; member_id: string }>(
    "select id, member_id from agent_run order by id",
  );
  expect(runs.rows).toEqual([
    { id: "run-departed", member_id: "member_revoked_org-left_user-ada" },
    { id: "run-org1", member_id: "member-ada-org1" },
    { id: "run-org2", member_id: "member-ada-org2" },
    { id: "run-personal", member_id: "member_personal_user-grace" },
  ]);

  const departed = await client.query<{ id: string; role: string; revoked_at: string | null }>(
    "select id, role, revoked_at from member where id = 'member_revoked_org-left_user-ada'",
  );
  expect(departed.rows).toHaveLength(1);
  expect(departed.rows[0]).toMatchObject({
    id: "member_revoked_org-left_user-ada",
    role: "member",
  });
  expect(departed.rows[0]?.revoked_at).not.toBeNull();

  const oldColumns = await client.query<{ table_name: string; column_name: string }>(`
    select table_name, column_name
      from information_schema.columns
     where table_name = 'chat_thread'
       and column_name in ('user_id', 'account_id')
  `);
  expect(oldColumns.rows).toEqual([]);

  const missing = await client.query<{ threads: number; runs: number }>(`
    select
      (select count(*)::int from chat_thread where member_id is null) as threads,
      (select count(*)::int from agent_run where member_id is null) as runs
  `);
  expect(missing.rows[0]).toEqual({ threads: 0, runs: 0 });
});
