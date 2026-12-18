import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { migrateLegacyDemoOrganization } from "./demo-migration";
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
  user,
  workspace,
  workspaceActivity,
} from "./schema";
import { testDatabase } from "./test-support/database";

const periodStart = new Date("2026-12-01T00:00:00.000Z");
const periodEnd = new Date("2027-01-01T00:00:00.000Z");

async function legacyRows(database: Awaited<ReturnType<typeof testDatabase>>) {
  await database.insert(user).values({ id: "user-ada", name: "Ada", email: "ada@example.com" });
  await database.insert(organization).values({ id: "acct_demo", name: "Demo", slug: "demo" });
  await database
    .insert(member)
    .values({ id: "member-ada", organizationId: "acct_demo", userId: "user-ada", role: "owner" });
  await database.insert(invitation).values({
    id: "invite-1",
    organizationId: "acct_demo",
    email: "bob@example.com",
    role: "member",
    expiresAt: periodEnd,
    inviterId: "user-ada",
  });
  await database.insert(organizationSecret).values({
    organizationId: "acct_demo",
    useCase: "chat",
    provider: "openai",
    modelName: "gpt-test",
    keyCiphertext: "cipher",
    keyMask: "mask",
    updatedByUserId: "user-ada",
  });
  await database
    .update(entitlement)
    .set({ planId: "pro", seats: 5 })
    .where(and(eq(entitlement.ownerType, "organization"), eq(entitlement.ownerId, "acct_demo")));
  await database
    .insert(workspace)
    .values({ id: "ws-1", organizationId: "acct_demo", name: "Launch", docRoomId: "room-1" });
  await database
    .insert(workspaceActivity)
    .values({ id: "act-1", workspaceId: "ws-1", organizationId: "acct_demo", kind: "CREATED" });
  await database.insert(media).values({
    id: "media-1",
    uploadedByUserId: "user-ada",
    organizationId: "acct_demo",
    contentType: "image/png",
    byteSize: 12,
    storageKey: "key-1",
  });
  await database.insert(billingSubscription).values({
    ownerType: "organization",
    ownerId: "acct_demo",
    providerCustomerId: "cus_1",
    providerSubscriptionId: "sub_1",
    planId: "pro",
    status: "active",
    seats: 5,
    currentPeriodStart: periodStart,
    currentPeriodEnd: periodEnd,
  });
  await database.insert(billingInvoice).values({
    id: "invoice-1",
    ownerType: "organization",
    ownerId: "acct_demo",
    periodStart,
    periodEnd,
    amountCents: 100,
    currency: "usd",
    status: "paid",
    hostedUrl: "https://example.com/invoice",
  });
  await database.insert(creditReservation).values({
    runId: "run-1",
    ownerType: "organization",
    ownerId: "acct_demo",
    memberId: "member-ada",
    credits: 2,
    periodStart,
  });
}

async function expectMigrated(database: Awaited<ReturnType<typeof testDatabase>>) {
  expect(
    await database.select().from(organization).where(eq(organization.id, "acct_demo")),
  ).toEqual([]);
  expect(
    await database.select().from(organization).where(eq(organization.id, "org_demo")),
  ).toMatchObject([{ id: "org_demo", name: "Demo organization", slug: "demo" }]);

  expect(
    await database.select().from(member).where(eq(member.organizationId, "acct_demo")),
  ).toEqual([]);
  expect(
    await database.select().from(member).where(eq(member.organizationId, "org_demo")),
  ).toMatchObject([{ id: "member-ada", organizationId: "org_demo" }]);

  expect(
    await database.select().from(invitation).where(eq(invitation.organizationId, "org_demo")),
  ).toMatchObject([{ id: "invite-1" }]);

  expect(
    await database
      .select()
      .from(organizationSecret)
      .where(eq(organizationSecret.organizationId, "org_demo")),
  ).toMatchObject([{ organizationId: "org_demo", useCase: "chat", modelName: "gpt-test" }]);

  expect(
    await database.select().from(entitlement).where(eq(entitlement.ownerId, "acct_demo")),
  ).toEqual([]);
  expect(
    await database
      .select()
      .from(entitlement)
      .where(and(eq(entitlement.ownerType, "organization"), eq(entitlement.ownerId, "org_demo"))),
  ).toMatchObject([{ planId: "pro", seats: 5 }]);

  expect(
    await database
      .select()
      .from(creditReservation)
      .where(
        and(
          eq(creditReservation.ownerType, "organization"),
          eq(creditReservation.ownerId, "org_demo"),
        ),
      ),
  ).toMatchObject([{ runId: "run-1" }]);

  expect(
    await database
      .select()
      .from(billingSubscription)
      .where(eq(billingSubscription.ownerId, "org_demo")),
  ).toMatchObject([{ providerSubscriptionId: "sub_1" }]);

  expect(
    await database.select().from(billingInvoice).where(eq(billingInvoice.ownerId, "org_demo")),
  ).toMatchObject([{ id: "invoice-1" }]);

  expect(
    await database.select().from(workspace).where(eq(workspace.organizationId, "org_demo")),
  ).toMatchObject([{ id: "ws-1" }]);
  expect(
    await database
      .select()
      .from(workspaceActivity)
      .where(eq(workspaceActivity.organizationId, "org_demo")),
  ).toMatchObject([{ id: "act-1" }]);
  expect(
    await database.select().from(media).where(eq(media.organizationId, "org_demo")),
  ).toMatchObject([{ id: "media-1" }]);
}

describe("legacy demo organization migration", () => {
  it("moves a legacy acct_demo organization and its rows to org_demo", async () => {
    const database = await testDatabase();
    await legacyRows(database);

    await migrateLegacyDemoOrganization(database as never);

    await expectMigrated(database);
  });

  it("still moves legacy rows when org_demo already exists and removes acct_demo", async () => {
    const database = await testDatabase();
    await legacyRows(database);
    await database
      .update(organization)
      .set({ slug: "acct_demo_legacy" })
      .where(eq(organization.id, "acct_demo"));
    await database
      .insert(organization)
      .values({ id: "org_demo", name: "Demo organization", slug: "demo" });

    await migrateLegacyDemoOrganization(database as never);

    await expectMigrated(database);
  });
});
