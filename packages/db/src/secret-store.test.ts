import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { organization } from "./schema";
import type { SecretDatabase, SecretStores } from "./secret-store";
import { secretStores } from "./secret-store";
import { testDatabase } from "./test-support/database";
import type { TestDatabase } from "./test-support/database";

let database: TestDatabase;
let store: SecretStores;

const SAVED_AT = new Date("2026-12-15T09:00:00Z");
const FAILED_AT = new Date("2026-12-15T09:05:00Z");

const chatSecret = {
  organizationId: "org-1",
  useCase: "chat" as const,
  provider: "openai" as const,
  baseUrl: "https://api.openai.com/v1",
  modelName: "gpt-4.1-mini",
  keyCiphertext: "v1:AAAA",
  keyMask: "••••1234",
  updatedByUserId: "user-ada",
  updatedAt: SAVED_AT,
  lastFailureReason: null,
  lastFailedAt: null,
};

const titleSecret = {
  ...chatSecret,
  useCase: "title" as const,
  provider: "groq" as const,
  baseUrl: null,
  modelName: "llama-3.3-70b-versatile",
  keyCiphertext: "v1:BBBB",
  keyMask: "••••9999",
};

beforeEach(async () => {
  database = await testDatabase();

  await database.insert(organization).values({ id: "org-1", name: "Orbit", slug: "orbit" });

  store = secretStores(database as unknown as SecretDatabase);
});

describe("the secret store", () => {
  it("finds nothing for an organization that never saved a secret", async () => {
    await expect(store.find("org-1")).resolves.toEqual([]);
    await expect(store.findOne({ organizationId: "org-1", useCase: "chat" })).resolves.toBeNull();
  });

  it("reads back the secret it saved", async () => {
    await store.save(chatSecret);

    await expect(store.find("org-1")).resolves.toEqual([chatSecret]);
    await expect(store.findOne({ organizationId: "org-1", useCase: "chat" })).resolves.toEqual(
      chatSecret,
    );
    await expect(store.findOne({ organizationId: "org-1", useCase: "title" })).resolves.toBeNull();
    await expect(store.find("org-2")).resolves.toEqual([]);
  });

  it("keeps one row per use case and leaves the other use case alone", async () => {
    await store.save(chatSecret);
    await store.save(titleSecret);

    const nextChat = {
      ...chatSecret,
      provider: "gemini" as const,
      baseUrl: null,
      modelName: "gemini-2.0-flash",
      keyCiphertext: "v1:CCCC",
      keyMask: "••••7777",
      updatedByUserId: "user-bob",
      updatedAt: new Date("2026-12-15T10:00:00Z"),
    };
    await store.save(nextChat);

    const rows = await store.find("org-1");
    expect(rows).toHaveLength(2);
    expect(rows).toContainEqual(nextChat);
    expect(rows).toContainEqual(titleSecret);
  });

  it("records a failure on one use case and leaves the secret alone", async () => {
    await store.save(chatSecret);
    await store.save(titleSecret);

    await store.recordFailure({
      organizationId: "org-1",
      useCase: "chat",
      reason: "model-unauthorized: invalid api key",
      at: FAILED_AT,
    });

    const rows = await store.find("org-1");
    expect(rows).toContainEqual({
      ...chatSecret,
      lastFailureReason: "model-unauthorized: invalid api key",
      lastFailedAt: FAILED_AT,
    });
    expect(rows).toContainEqual(titleSecret);
  });

  it("ignores a failure for an organization with no secret", async () => {
    await expect(
      store.recordFailure({
        organizationId: "org-missing",
        useCase: "chat",
        reason: "model-rate-limited",
        at: FAILED_AT,
      }),
    ).resolves.toBeUndefined();
  });

  it("refuses a secret for an organization that does not exist", async () => {
    await expect(store.save({ ...chatSecret, organizationId: "org-missing" })).rejects.toThrow();
  });

  it("removes the secrets when their organization is deleted", async () => {
    await store.save(chatSecret);
    await store.save(titleSecret);

    await database.delete(organization).where(eq(organization.id, "org-1"));

    await expect(store.find("org-1")).resolves.toEqual([]);
  });
});
