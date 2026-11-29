import { fileURLToPath } from "node:url";

import { loadEnvironment } from "@v2/config/env";

import { createDatabase } from "./database";
import { DEMO_WORKSPACE_ACTIVITIES, DEMO_WORKSPACES } from "./demo";
import { docRoom, organization, workspace, workspaceActivity } from "./schema";

// See `migrate.ts`: the seed runs from the same root command and needs the
// repository's environment files when the shell has not exported the settings.
loadEnvironment(fileURLToPath(new URL("../../../", import.meta.url)));

const url = process.env.DATABASE_URL;

if (url === undefined || url.length === 0) {
  throw new Error("DATABASE_URL is required to seed the v2 database");
}

const { database, pool } = createDatabase(url);

try {
  // The demo workspaces belong to this account. A person joins it by being
  // invited; the seed only creates the tenant the rows name.
  await database
    .insert(organization)
    .values({ id: "acct_demo", name: "Demo account", slug: "demo-account" })
    .onConflictDoNothing();
  await database.insert(workspace).values(DEMO_WORKSPACES).onConflictDoNothing();
  await database.insert(workspaceActivity).values(DEMO_WORKSPACE_ACTIVITIES).onConflictDoNothing();
  await database
    .insert(docRoom)
    .values(DEMO_WORKSPACES.map((demo) => ({ roomId: demo.docRoomId })))
    .onConflictDoNothing();
  console.log(
    `[db] demo workspaces ${DEMO_WORKSPACES.map((demo) => demo.id).join(", ")} are present`,
  );
} finally {
  await pool.end();
}
