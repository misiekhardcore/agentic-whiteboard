import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { organization } from "./schema";
import { testDatabase } from "./test-support/database";
import type { TestDatabase } from "./test-support/database";
import type { LlmUsageDatabase, LlmUsageStores } from "./usage-store";
import { usageStores } from "./usage-store";

let database: TestDatabase;
let store: LlmUsageStores;

const AT = new Date("2026-12-19T10:00:00.000Z");

const chatEvent = {
  organizationId: "org-1",
  memberId: "member-ada",
  conversationId: "thread-1",
  runId: "run-1",
  messageId: "message-1",
  useCase: "chat" as const,
  provider: "openai" as const,
  model: "org-model",
  modelSource: "organization" as const,
  inputTokens: 12,
  outputTokens: 5,
  cachedTokens: 3,
  latencyMs: 240,
  status: "success" as const,
  errorReason: null,
  createdAt: AT,
};

const titleEvent = {
  ...chatEvent,
  conversationId: "thread-1",
  runId: null,
  messageId: null,
  useCase: "title" as const,
  provider: "groq" as const,
  model: "title-model",
  modelSource: "deployment" as const,
  inputTokens: 10,
  outputTokens: 4,
  cachedTokens: 0,
  latencyMs: 90,
  createdAt: new Date("2026-12-19T10:01:00.000Z"),
};

beforeEach(async () => {
  database = await testDatabase();

  await database.insert(organization).values({ id: "org-1", name: "Orbit", slug: "orbit" });
  await database.insert(organization).values({ id: "org-2", name: "Other", slug: "other" });

  store = usageStores(database as unknown as LlmUsageDatabase);
});

describe("the LLM usage store", () => {
  it("appends a chat event and reads every recorded field back", async () => {
    await store.append(chatEvent);

    const rows = await store.list({ organizationId: "org-1" });

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject(chatEvent);
    expect(rows[0]?.id.length).toBeGreaterThan(0);
  });

  it("stores a title event with no run or message", async () => {
    await store.append(titleEvent);

    const rows = await store.list({ organizationId: "org-1" });

    expect(rows).toEqual([expect.objectContaining(titleEvent)]);
    expect(rows[0]?.runId).toBeNull();
    expect(rows[0]?.messageId).toBeNull();
  });

  it("appends one row per call without collapsing identical runs", async () => {
    await store.append(chatEvent);
    await store.append({ ...chatEvent, latencyMs: 300 });

    const rows = await store.list({ organizationId: "org-1" });

    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.latencyMs).sort()).toEqual([240, 300]);
  });

  it("keeps each organization's events separate", async () => {
    await store.append(chatEvent);
    await store.append({ ...chatEvent, organizationId: "org-2" });

    await expect(store.list({ organizationId: "org-1" })).resolves.toHaveLength(1);
    await expect(store.list({ organizationId: "org-2" })).resolves.toHaveLength(1);
  });

  it("removes events when their organization is deleted", async () => {
    await store.append(chatEvent);

    await database.delete(organization).where(eq(organization.id, "org-1"));

    await expect(store.list({ organizationId: "org-1" })).resolves.toEqual([]);
  });
});
