import { fileURLToPath } from "node:url";

import { loadEnvironment } from "@v2/config/env";
import { required } from "@v2/config/env/read";

import { createDatabase } from "./database";
import { DEMO_WORKSPACE_ACTIVITIES, DEMO_WORKSPACES } from "./demo";
import { migrateLegacyDemoOrganization } from "./demo-migration";
import { docRoom, organization, workspace, workspaceActivity } from "./schema";

loadEnvironment(fileURLToPath(new URL("../../../", import.meta.url)));

const url = required(process.env, "DATABASE_URL", "it seeds the v2 database.");

const { database, pool } = createDatabase(url);

try {
  await migrateLegacyDemoOrganization(database);

  await database
    .insert(organization)
    .values({ id: "org_demo", name: "Demo organization", slug: "demo" })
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
