#!/usr/bin/env node
/* global process, console */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const repositoryRoot = resolve(import.meta.dirname, "../..");
const stateDirectory = join(repositoryRoot, ".tmp-cloud");
const installDirectory = join(stateDirectory, "pg");
const databaseDirectory = join(installDirectory, "data");
const embeddedVersion = "17.12.0-beta.19";

const port = Number(process.env.CLOUD_DB_PORT ?? "55433");
const database = process.env.CLOUD_DB_NAME ?? "agentic_whiteboard_v2";

if (!existsSync(join(installDirectory, "node_modules", "embedded-postgres"))) {
  console.log(
    `[cloud-db] installing embedded-postgres@${embeddedVersion} into ${installDirectory}`,
  );
  const install = spawnSync(
    "npm",
    [
      "install",
      "--prefix",
      installDirectory,
      "--no-save",
      "--no-package-lock",
      `embedded-postgres@${embeddedVersion}`,
    ],
    { stdio: "inherit" },
  );

  if (install.status !== 0) process.exit(install.status ?? 1);
}

const requireFromState = createRequire(join(installDirectory, "package.json"));
const entry = requireFromState.resolve("embedded-postgres");
const imported = await import(pathToFileURL(entry).href);
const EmbeddedPostgres = imported.default ?? imported.EmbeddedPostgres ?? imported;

const postgres = new EmbeddedPostgres({
  databaseDir: databaseDirectory,
  user: "postgres",
  password: "postgres",
  port,
  persistent: true,
});

if (!existsSync(join(databaseDirectory, "PG_VERSION"))) {
  console.log(`[cloud-db] initialising a cluster in ${databaseDirectory}`);
  await postgres.initialise();
}

await postgres.start();

try {
  await postgres.createDatabase(database);
  console.log(`[cloud-db] created database ${database}`);
} catch (error) {
  if (!/already exists/i.test(String(error))) throw error;
}

let stopping = false;

async function shutdown(signal) {
  if (stopping) return;
  stopping = true;

  console.log(`[cloud-db] ${signal} received, stopping`);
  await postgres.stop();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

console.log(`[cloud-db] ready on 127.0.0.1:${port} (database ${database})`);
