import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import type { DatabaseSource } from "./database";
import { createIdentityStore } from "./identity-store";
import type { IdentityStore } from "./identity-store";
import { member, organization, user } from "./schema";
import { testDatabase } from "./test-support/database";
import type { TestDatabase } from "./test-support/database";

const NOW = new Date("2026-12-17T12:00:00Z");

let database: TestDatabase;
let store: IdentityStore;

function source(): DatabaseSource {
  return { database: database as never, pool: { end: () => Promise.resolve() } as never };
}

beforeEach(async () => {
  database = await testDatabase();
  store = createIdentityStore(source());

  await database.insert(user).values([
    { id: "user-ada", name: "Ada", email: "ada@example.com" },
    { id: "user-bob", name: "Bob", email: "bob@example.com" },
  ]);
  await database
    .insert(organization)
    .values([
      { id: "org-shared", name: "Shared", slug: "shared" },
      { id: "org-left", name: "Left", slug: "left" },
    ])
    .onConflictDoNothing();
  await database.insert(member).values([
    { id: "member-ada-shared", organizationId: "org-shared", userId: "user-ada", role: "admin" },
    {
      id: "member-ada-left",
      organizationId: "org-left",
      userId: "user-ada",
      role: "owner",
      revokedAt: NOW,
    },
  ]);
});

describe("session membership", () => {
  it("resolves the active shared organization membership", async () => {
    await expect(
      store.sessionMembership({ userId: "user-ada", activeOrganizationId: "org-shared" }),
    ).resolves.toEqual({
      memberId: "member-ada-shared",
      organizationId: "org-shared",
      role: "admin",
      organizationName: "Shared",
      personal: false,
    });
  });

  it("resolves the personal membership when no organization is active", async () => {
    await expect(
      store.sessionMembership({ userId: "user-ada", activeOrganizationId: null }),
    ).resolves.toEqual({
      memberId: "member_personal_user-ada",
      organizationId: "user-ada",
      role: "owner",
      organizationName: "Ada",
      personal: true,
    });
  });

  it("falls back to the personal membership when the active membership is revoked", async () => {
    await expect(
      store.sessionMembership({ userId: "user-ada", activeOrganizationId: "org-left" }),
    ).resolves.toMatchObject({
      memberId: "member_personal_user-ada",
      organizationId: "user-ada",
      personal: true,
    });
  });

  it("falls back to the personal membership when the active organization does not exist", async () => {
    await expect(
      store.sessionMembership({ userId: "user-ada", activeOrganizationId: "org-missing" }),
    ).resolves.toMatchObject({
      memberId: "member_personal_user-ada",
      organizationId: "user-ada",
      personal: true,
    });
  });

  it("resolves another person's active organization to their own personal membership", async () => {
    await expect(
      store.sessionMembership({ userId: "user-bob", activeOrganizationId: "org-shared" }),
    ).resolves.toMatchObject({
      memberId: "member_personal_user-bob",
      organizationId: "user-bob",
      personal: true,
    });
  });

  it("returns null for a person with no live membership", async () => {
    await database
      .update(member)
      .set({ revokedAt: NOW })
      .where(eq(member.id, "member_personal_user-ada"));

    await expect(
      store.sessionMembership({ userId: "user-ada", activeOrganizationId: null }),
    ).resolves.toBeNull();
  });
});
