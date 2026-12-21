import { and, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import {
  billingInvoice,
  billingSubscription,
  creditReservation,
  entitlement,
  invitation,
  media,
  member,
  organization,
  organizationSecret,
  workspace,
  workspaceActivity,
} from "./schema";

export type DemoMigrationDatabase = NodePgDatabase<Record<string, unknown>>;

export async function migrateLegacyDemoOrganization(
  database: DemoMigrationDatabase,
): Promise<void> {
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
    }

    await tx
      .update(member)
      .set({ organizationId: "org_demo" })
      .where(eq(member.organizationId, "acct_demo"));
    await tx
      .update(invitation)
      .set({ organizationId: "org_demo" })
      .where(eq(invitation.organizationId, "acct_demo"));

    const legacySecrets = await tx
      .select()
      .from(organizationSecret)
      .where(eq(organizationSecret.organizationId, "acct_demo"));
    for (const legacySecret of legacySecrets) {
      const [currentSecret] = await tx
        .select({ organizationId: organizationSecret.organizationId })
        .from(organizationSecret)
        .where(
          and(
            eq(organizationSecret.organizationId, "org_demo"),
            eq(organizationSecret.useCase, legacySecret.useCase),
          ),
        )
        .limit(1);
      if (currentSecret === undefined) {
        await tx.insert(organizationSecret).values({ ...legacySecret, organizationId: "org_demo" });
      }
    }

    const [legacyEntitlement] = await tx
      .select()
      .from(entitlement)
      .where(and(eq(entitlement.ownerType, "organization"), eq(entitlement.ownerId, "acct_demo")))
      .limit(1);
    if (legacyEntitlement !== undefined) {
      await tx
        .insert(entitlement)
        .values({ ...legacyEntitlement, ownerId: "org_demo" })
        .onConflictDoUpdate({
          target: [entitlement.ownerType, entitlement.ownerId],
          set: {
            planId: legacyEntitlement.planId,
            seats: legacyEntitlement.seats,
            periodStart: legacyEntitlement.periodStart,
            periodEnd: legacyEntitlement.periodEnd,
            updatedAt: legacyEntitlement.updatedAt,
          },
        });
      await tx
        .update(creditReservation)
        .set({ ownerId: "org_demo" })
        .where(
          and(
            eq(creditReservation.ownerType, "organization"),
            eq(creditReservation.ownerId, "acct_demo"),
          ),
        );
      await tx
        .delete(entitlement)
        .where(
          and(eq(entitlement.ownerType, "organization"), eq(entitlement.ownerId, "acct_demo")),
        );
    }

    await tx
      .update(billingInvoice)
      .set({ ownerId: "org_demo" })
      .where(
        and(eq(billingInvoice.ownerType, "organization"), eq(billingInvoice.ownerId, "acct_demo")),
      );

    const [legacySubscription] = await tx
      .select({ ownerId: billingSubscription.ownerId })
      .from(billingSubscription)
      .where(
        and(
          eq(billingSubscription.ownerType, "organization"),
          eq(billingSubscription.ownerId, "acct_demo"),
        ),
      )
      .limit(1);
    if (legacySubscription !== undefined) {
      const [currentSubscription] = await tx
        .select({ ownerId: billingSubscription.ownerId })
        .from(billingSubscription)
        .where(
          and(
            eq(billingSubscription.ownerType, "organization"),
            eq(billingSubscription.ownerId, "org_demo"),
          ),
        )
        .limit(1);
      if (currentSubscription === undefined) {
        await tx
          .update(billingSubscription)
          .set({ ownerId: "org_demo" })
          .where(
            and(
              eq(billingSubscription.ownerType, "organization"),
              eq(billingSubscription.ownerId, "acct_demo"),
            ),
          );
      } else {
        await tx
          .delete(billingSubscription)
          .where(
            and(
              eq(billingSubscription.ownerType, "organization"),
              eq(billingSubscription.ownerId, "acct_demo"),
            ),
          );
      }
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
    await tx.delete(organization).where(eq(organization.id, "acct_demo"));
  });
}
