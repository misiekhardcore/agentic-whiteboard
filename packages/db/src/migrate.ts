import { fileURLToPath } from "node:url";

import { loadEnvironment } from "@v2/config/env";

import { setupCheckpointSchema } from "./checkpoint-migration";
import { migrateDatabase } from "./migrations";

loadEnvironment(fileURLToPath(new URL("../../../", import.meta.url)));

const url = process.env.DATABASE_URL;

if (url === undefined || url.length === 0) {
  throw new Error("DATABASE_URL is required to migrate the v2 database");
}

await migrateDatabase(url);
await setupCheckpointSchema(url);

console.log("[db] migrations applied");
