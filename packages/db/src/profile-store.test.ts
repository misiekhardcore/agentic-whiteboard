import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { DatabaseSource } from "./database";
import { createProfileStore } from "./profile-store";
import type { ProfileStore } from "./profile-store";
import { account, member, organization, user } from "./schema";

function source(database: ReturnType<typeof drizzle>): DatabaseSource {
  return { database: database as never, pool: { end: () => Promise.resolve() } as never };
}

const clients: PGlite[] = [];
let database: ReturnType<typeof drizzle>;
let store: ProfileStore;

beforeEach(async () => {
  const client = new PGlite({ extensions: { vector } });
  clients.push(client);
  database = drizzle(client);

  await migrate(database, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });

  await database.insert(user).values([
    { id: "user-ada", name: "Ada", email: "ada@example.com", emailVerified: true },
    { id: "user-bob", name: "Bob", email: "bob@example.com" },
  ]);
  await database.insert(organization).values({ id: "org-1", name: "Orbit", slug: "orbit" });
  await database.insert(member).values([
    { id: "member-ada-org", organizationId: "org-1", userId: "user-ada", role: "admin" },
    { id: "member-bob-org", organizationId: "org-1", userId: "user-bob", role: "member" },
  ]);

  store = createProfileStore(source(database));
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

describe("the profile store", () => {
  it("reads the person's profile with the defaults for a fresh row", async () => {
    expect(await store.profile("user-ada")).toMatchObject({
      userId: "user-ada",
      name: "Ada",
      email: "ada@example.com",
      emailVerified: true,
      image: null,
      preferences: {
        theme: "system",
        timeZone: "UTC",
        readAloud: false,
        readAloudVoice: "",
      },
    });
  });

  it("creates the settings row on the first read aloud save and keeps the stored choice", async () => {
    await store.updatePreferences({ userId: "user-ada", preferences: { readAloud: true } });

    expect(await store.profile("user-ada")).toMatchObject({
      preferences: { readAloud: true, readAloudVoice: "" },
    });
  });

  it("saves the voice beside the toggle without changing the toggle", async () => {
    await store.updatePreferences({ userId: "user-ada", preferences: { readAloud: true } });
    await store.updatePreferences({
      userId: "user-ada",
      preferences: { readAloudVoice: "Daniel" },
    });

    expect(await store.profile("user-ada")).toMatchObject({
      preferences: { readAloud: true, readAloudVoice: "Daniel" },
    });

    await store.updatePreferences({ userId: "user-ada", preferences: { readAloud: false } });

    expect(await store.profile("user-ada")).toMatchObject({
      preferences: { readAloud: false, readAloudVoice: "Daniel" },
    });
  });

  it("clears the voice back to the browser default", async () => {
    await store.updatePreferences({
      userId: "user-ada",
      preferences: { readAloudVoice: "Daniel" },
    });
    await store.updatePreferences({ userId: "user-ada", preferences: { readAloudVoice: "" } });

    expect((await store.profile("user-ada"))?.preferences.readAloudVoice).toBe("");
  });

  it("stores every preference together with one update", async () => {
    await store.updatePreferences({
      userId: "user-ada",
      preferences: {
        theme: "dark",
        timeZone: "Europe/Warsaw",
        readAloud: true,
        readAloudVoice: "Daniel",
      },
    });

    expect(await store.profile("user-ada")).toMatchObject({
      preferences: {
        theme: "dark",
        timeZone: "Europe/Warsaw",
        readAloud: true,
        readAloudVoice: "Daniel",
      },
    });
  });

  it("tells an account with a password from one that signs in with a provider", async () => {
    await database.insert(account).values({
      id: "account-ada",
      accountId: "ada@example.com",
      providerId: "credential",
      userId: "user-ada",
    });

    expect(await store.hasPassword("user-ada")).toBe(true);
    expect(await store.hasPassword("user-bob")).toBe(false);
  });

  it("reads whether the person signs in with a password", async () => {
    await database.insert(account).values({
      id: "account-ada",
      accountId: "ada@example.com",
      providerId: "credential",
      userId: "user-ada",
    });

    expect(await store.profile("user-ada")).toMatchObject({ hasPassword: true });
    expect(await store.profile("user-bob")).toMatchObject({ hasPassword: false });
  });

  it("updates the name and the picture", async () => {
    await store.updateProfile({
      userId: "user-ada",
      name: "Dana",
      image: "data:image/png;base64,AA==",
    });

    expect(await store.profile("user-ada")).toMatchObject({
      name: "Dana",
      image: "data:image/png;base64,AA==",
    });
  });

  it("keeps the picture when only the name changes", async () => {
    await store.updateProfile({ userId: "user-ada", image: "data:image/png;base64,AA==" });
    await store.updateProfile({ userId: "user-ada", name: "Dana" });

    expect(await store.profile("user-ada")).toMatchObject({
      name: "Dana",
      image: "data:image/png;base64,AA==",
    });
  });

  it("clears the picture when it is set to null", async () => {
    await store.updateProfile({ userId: "user-ada", image: "data:image/png;base64,AA==" });
    await store.updateProfile({ userId: "user-ada", image: null });

    expect((await store.profile("user-ada"))?.image).toBeNull();
  });

  it("stores the theme and the time zone", async () => {
    await store.updatePreferences({
      userId: "user-ada",
      preferences: { theme: "dark", timeZone: "Europe/Warsaw" },
    });

    expect(await store.profile("user-ada")).toMatchObject({
      preferences: { theme: "dark", timeZone: "Europe/Warsaw" },
    });
  });

  it("lists the personal account first and every shared one with the person's role", async () => {
    expect(await store.accounts("user-ada")).toEqual([
      { id: "user-ada", name: "Ada", role: null, personal: true },
      { id: "org-1", name: "Orbit", role: "admin", personal: false },
    ]);
  });
});
