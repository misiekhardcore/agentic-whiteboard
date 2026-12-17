import { fileURLToPath } from "node:url";

import { loadEnvironment } from "@v2/config/env";
import { required } from "@v2/config/env/read";
import { and, eq } from "drizzle-orm";

import { createDatabase } from "./database";
import { DEMO_WORKSPACE_ACTIVITIES, DEMO_WORKSPACES } from "./demo";
import {
  billingSubscription,
  docRoom,
  entitlement,
  invitation,
  media,
  member,
  modelConfig,
  organization,
  workspace,
  workspaceActivity,
} from "./schema";

loadEnvironment(fileURLToPath(new URL("../../../", import.meta.url)));

const url = required(process.env, "DATABASE_URL", "it seeds the v2 database.");

const { database, pool } = createDatabase(url);

try {
  await database.transaction(async (tx) => {
    const legacy = await tx
      .select({ id: organization.id })
      .from(organization)
      .where(eq(organization.id, "acct_demo"))
      .limit(1);
    if (legacy.length === 0) return;

    const current = await tx
      .select({ id: organization.id })
      .from(organization)
      .where(eq(organization.id, "org_demo"))
      .limit(1);

    if (current.length === 0) {
      await tx
        .update(organization)
        .set({ slug: "acct_demo_legacy" })
        .where(eq(organization.id, "acct_demo"));
      await tx
        .insert(organization)
        .values({ id: "org_demo", name: "Demo organization", slug: "demo" });
      await tx
        .update(member)
        .set({ organizationId: "org_demo" })
        .where(eq(member.organizationId, "acct_demo"));
      await tx
        .update(invitation)
        .set({ organizationId: "org_demo" })
        .where(eq(invitation.organizationId, "acct_demo"));
      await tx
        .update(modelConfig)
        .set({ organizationId: "org_demo" })
        .where(eq(modelConfig.organizationId, "acct_demo"));
      await tx
        .update(entitlement)
        .set({ ownerId: "org_demo" })
        .where(
          and(eq(entitlement.ownerType, "organization"), eq(entitlement.ownerId, "acct_demo")),
        );
      await tx
        .update(billingSubscription)
        .set({ ownerId: "org_demo" })
        .where(
          and(
            eq(billingSubscription.ownerType, "organization"),
            eq(billingSubscription.ownerId, "acct_demo"),
          ),
        );
    }

    await tx
      .update(workspace)
      .set({ organizationId: "org_demo" })
      .where(eq(workspace.organizationId, "acct_demo"));
    await tx
      .update(workspaceActivity)
      .set({ organizationId: "org_demo" })
      .where(eq(workspaceActivity.organizationId, "acct_demo"));
    await tx
      .update(media)
      .set({ organizationId: "org_demo" })
      .where(eq(media.organizationId, "acct_demo"));
    if (current.length === 0) {
      await tx.delete(organization).where(eq(organization.id, "acct_demo"));
    }
  });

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
