import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import type { ModelConfigDatabase, ModelConfigStores } from "./model-config-store";
import { modelConfigStores } from "./model-config-store";
import { organization } from "./schema";
import { testDatabase } from "./test-support/database";
import type { TestDatabase } from "./test-support/database";

let database: TestDatabase;
let store: ModelConfigStores;

const SAVED_AT = new Date("2026-12-15T09:00:00Z");
const FAILED_AT = new Date("2026-12-15T09:05:00Z");

const record = {
  organizationId: "org-1",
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

beforeEach(async () => {
  database = await testDatabase();

  await database.insert(organization).values({ id: "org-1", name: "Orbit", slug: "orbit" });

  store = modelConfigStores(database as unknown as ModelConfigDatabase);
});

describe("the model config store", () => {
  it("finds nothing for an organization that never saved a model", async () => {
    await expect(store.find("org-1")).resolves.toBeNull();
  });

  it("reads back the row it saved", async () => {
    await store.save(record);

    await expect(store.find("org-1")).resolves.toEqual(record);
    await expect(store.find("user-ada")).resolves.toBeNull();
  });

  it("keeps one row per organization and overwrites it on the next save", async () => {
    await store.save(record);

    const next = {
      ...record,
      provider: "groq" as const,
      baseUrl: null,
      modelName: "llama-3.3-70b-versatile",
      keyCiphertext: "v1:BBBB",
      keyMask: "••••9999",
      updatedByUserId: "user-bob",
      updatedAt: new Date("2026-12-15T10:00:00Z"),
    };
    await store.save(next);

    await expect(store.find("org-1")).resolves.toEqual(next);
  });

  it("records a failure on the row and leaves the configuration alone", async () => {
    await store.save(record);

    await store.recordFailure({
      organizationId: "org-1",
      reason: "model-unauthorized: invalid api key",
      at: FAILED_AT,
    });

    await expect(store.find("org-1")).resolves.toEqual({
      ...record,
      lastFailureReason: "model-unauthorized: invalid api key",
      lastFailedAt: FAILED_AT,
    });
  });

  it("ignores a failure for an organization with no row", async () => {
    await expect(
      store.recordFailure({
        organizationId: "org-missing",
        reason: "model-rate-limited",
        at: FAILED_AT,
      }),
    ).resolves.toBeUndefined();
  });

  it("refuses a configuration for an organization that is not an organization", async () => {
    await expect(store.save({ ...record, organizationId: "org-missing" })).rejects.toThrow();
  });

  it("removes the configuration when its organization is deleted", async () => {
    await store.save(record);

    await database.delete(organization).where(eq(organization.id, "org-1"));

    await expect(store.find("org-1")).resolves.toBeNull();
  });
});
