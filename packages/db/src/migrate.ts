import { fileURLToPath } from "node:url";

import { loadEnvironment } from "@v2/config/env";
import { required } from "@v2/config/env/read";

import { setupCheckpointSchema } from "./checkpoint-migration";
import { migrateDatabase } from "./migrations";

loadEnvironment(fileURLToPath(new URL("../../../", import.meta.url)));

const url = required(process.env, "DATABASE_URL", "it migrates the v2 database.");

await migrateDatabase(url);
await setupCheckpointSchema(url);

console.log("[db] migrations applied");
