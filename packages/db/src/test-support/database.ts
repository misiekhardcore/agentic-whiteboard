import { createHash, randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, Pool, type QueryResultRow } from "pg";
import { afterEach } from "vitest";

export type TestDatabase = NodePgDatabase;
export type TestQueryResult<Row> = { rows: Row[]; rowCount: number | null };

export const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

const MISSING_DATABASE_URL =
  "DATABASE_URL is not set. Start the data services with `pnpm db:up --services db,redis` " +
  "and point DATABASE_URL at that Postgres, or run `pnpm test:int` after `pnpm db:up`.";

function connectionString(): string {
  const url = process.env.DATABASE_URL;
  if (url === undefined || url.trim() === "") throw new Error(MISSING_DATABASE_URL);
  return url;
}

function withDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  parsed.search = "";
  return parsed.toString();
}

function maintenanceUrl(url: string): string {
  return withDatabase(url, "postgres");
}

function identifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

async function withAdmin<T>(run: (admin: Client) => Promise<T>): Promise<T> {
  const admin = new Client({ connectionString: maintenanceUrl(connectionString()) });
  await admin.connect();
  try {
    return await run(admin);
  } finally {
    await admin.end();
  }
}

async function migrationDigest(): Promise<string> {
  const names = (await readdir(migrationsFolder)).filter((name) => name.endsWith(".sql")).sort();
  const hash = createHash("sha256");

  for (const name of names) {
    hash.update(name);
    hash.update(await readFile(join(migrationsFolder, name)));
  }
  hash.update(await readFile(join(migrationsFolder, "meta/_journal.json")));

  return hash.digest("hex").slice(0, 24);
}

async function createTemplate(): Promise<string> {
  const name = `template_test_${await migrationDigest()}`;

  await withAdmin(async (admin) => {
    await admin.query("select pg_advisory_lock(hashtext($1))", [name]);
    try {
      const found = await admin.query("select 1 from pg_database where datname = $1", [name]);

      if (found.rowCount === 0) {
        await admin.query(`create database ${identifier(name)}`);
        const client = new Client({ connectionString: withDatabase(connectionString(), name) });
        await client.connect();
        try {
          await migrate(drizzle(client), { migrationsFolder });
        } finally {
          await client.end();
        }
      }
    } finally {
      await admin.query("select pg_advisory_unlock(hashtext($1))", [name]);
    }
  });

  return name;
}

let template: Promise<string> | undefined;

function testTemplate(): Promise<string> {
  template ??= createTemplate();
  return template;
}

async function openDatabase(name: string): Promise<Client> {
  const client = new Client({ connectionString: withDatabase(connectionString(), name) });
  await client.connect();
  return client;
}

async function createEmptyDatabase(name: string): Promise<Client> {
  await withAdmin(async (admin) => {
    await admin.query(`create database ${identifier(name)}`);
  });

  return openDatabase(name);
}

async function createClone(templateName: string, name: string): Promise<void> {
  await withAdmin(async (admin) => {
    await admin.query(`create database ${identifier(name)} template ${identifier(templateName)}`);
  });
}

function cloneName(): string {
  return `test_${randomUUID().replaceAll("-", "")}`;
}

export class TestClient {
  readonly database: string;
  readonly #connection: Promise<Client>;

  constructor(database: string, connection: Promise<Client>) {
    this.database = database;
    this.#connection = connection;
  }

  connection(): Promise<Client> {
    return this.#connection;
  }

  async exec(sql: string): Promise<void> {
    const client = await this.#connection;
    await client.query(sql);
  }

  async query<Row = Record<string, unknown>>(
    sql: string,
    values: unknown[] = [],
  ): Promise<TestQueryResult<Row>> {
    const client = await this.#connection;
    const result = await client.query<QueryResultRow>(sql, values);
    return { rows: result.rows as Row[], rowCount: result.rowCount };
  }

  async close(): Promise<void> {
    const client = await this.#connection;
    await client.end();
  }
}

const openClients: TestClient[] = [];
const openPools: Pool[] = [];
const openDatabases: string[] = [];

afterEach(async () => {
  await Promise.all(openPools.splice(0).map(async (pool) => pool.end()));
  await Promise.all(
    openClients.splice(0).map(async (client) => {
      try {
        await client.close();
      } catch {
        return;
      }
    }),
  );

  const databases = openDatabases.splice(0);
  if (databases.length === 0) return;

  await withAdmin(async (admin) => {
    for (const database of databases) {
      await admin.query(`drop database if exists ${identifier(database)} with (force)`);
    }
  });
});

export function testClient(): TestClient {
  const database = cloneName();
  openDatabases.push(database);
  const client = new TestClient(database, createEmptyDatabase(database));
  openClients.push(client);
  return client;
}

export async function migrateTestDatabase(client: TestClient): Promise<TestDatabase> {
  const database = drizzle(await client.connection());
  await migrate(database, { migrationsFolder });
  return database;
}

export async function testDatabase(): Promise<TestDatabase> {
  const templateName = await testTemplate();
  const database = cloneName();
  await createClone(templateName, database);
  openDatabases.push(database);

  const pool = new Pool({
    connectionString: withDatabase(connectionString(), database),
    max: 8,
  });
  openPools.push(pool);

  return drizzle(pool);
}
