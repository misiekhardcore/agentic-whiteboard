import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, describe, expect, it } from "vitest";

import { agentStores } from "./agent-store";
import type { AgentDatabase } from "./agent-store";
import { member, organization, user, workspace } from "./schema";

const clients: PGlite[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

async function stores() {
  const client = new PGlite();
  clients.push(client);
  const database = drizzle(client);

  await migrate(database, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });

  await database.insert(workspace).values({
    id: "ws-1",
    accountId: "account-1",
    name: "Product brief",
    status: "IN_PROGRESS",
    docRoomId: "doc-1",
  });

  return { store: agentStores(database as unknown as AgentDatabase), database };
}

const turn = (
  overrides: Partial<Parameters<ReturnType<typeof agentStores>["openRun"]>[0]> = {},
) => ({
  id: "run-1",
  conversationId: "conversation-1",
  messageId: "message-1",
  workspaceId: "ws-1",
  accountId: "account-1",
  requestedByUserId: "user-ada",
  ...overrides,
});

const now = new Date("2026-11-30T12:00:00.000Z");
const later = (seconds: number) => new Date(now.getTime() + seconds * 1_000);

describe("the agent run store", () => {
  it("opens one turn per message identity", async () => {
    const { store, database } = await stores();

    const first = await store.openRun(turn(), now);
    const second = await store.openRun(turn({ id: "run-2" }), now);

    expect(first.state).toBe("opened");
    expect(second).toMatchObject({ state: "existing", run: { id: "run-1" } });
    expect(await store.runsIn("conversation-1")).toHaveLength(1);
    expect(database).toBeDefined();
  });

  it("refuses a second running turn in the same conversation", async () => {
    const { store } = await stores();

    await store.openRun(turn(), now);
    const second = await store.openRun(turn({ id: "run-2", messageId: "message-2" }), now);

    expect(second).toEqual({ state: "busy" });
    expect(await store.runsIn("conversation-1")).toHaveLength(1);
  });

  it("lets a new turn start once the previous run finished", async () => {
    const { store } = await stores();

    await store.openRun(turn(), now);
    expect(await store.claimLease({ runId: "run-1", holder: "agent-a", now, ttlSeconds: 30 })).toBe(
      true,
    );
    await store.finishRun({ runId: "run-1", status: "idle", now });

    const second = await store.openRun(turn({ id: "run-2", messageId: "message-2" }), later(1));

    expect(second.state).toBe("opened");
  });

  it("claims the lease once and takes it over only after it expires", async () => {
    const { store } = await stores();
    await store.openRun(turn(), now);

    expect(await store.claimLease({ runId: "run-1", holder: "agent-a", now, ttlSeconds: 30 })).toBe(
      true,
    );
    expect(
      await store.claimLease({ runId: "run-1", holder: "agent-b", now: later(10), ttlSeconds: 30 }),
    ).toBe(false);
    expect(
      await store.claimLease({ runId: "run-1", holder: "agent-b", now: later(31), ttlSeconds: 30 }),
    ).toBe(true);
  });

  it("renews a lease while its holder is alive", async () => {
    const { store } = await stores();
    await store.openRun(turn(), now);
    await store.claimLease({ runId: "run-1", holder: "agent-a", now, ttlSeconds: 30 });

    expect(
      await store.heartbeat({ runId: "run-1", holder: "agent-a", now: later(20), ttlSeconds: 30 }),
    ).toBe(true);
    expect(
      await store.heartbeat({ runId: "run-1", holder: "agent-b", now: later(20), ttlSeconds: 30 }),
    ).toBe(false);

    const run = await store.getRun("run-1");
    expect(run?.leaseExpiresAt?.toISOString()).toBe(later(50).toISOString());
  });

  it("reaps a run whose lease expired as interrupted and frees the conversation", async () => {
    const { store } = await stores();
    await store.openRun(turn(), now);
    await store.claimLease({ runId: "run-1", holder: "agent-a", now, ttlSeconds: 30 });

    const reaped = await store.reapExpired(later(31));

    expect(reaped.map((run) => run.id)).toEqual(["run-1"]);
    const run = await store.getRun("run-1");
    expect(run).toMatchObject({ status: "interrupted", abortReason: "lease-expired" });
    expect(run?.leaseHolder).toBeNull();

    const next = await store.openRun(turn({ id: "run-2", messageId: "message-2" }), later(32));
    expect(next.state).toBe("opened");
  });

  it("does not overwrite a terminal status", async () => {
    const { store } = await stores();
    await store.openRun(turn(), now);
    await store.finishRun({ runId: "run-1", status: "aborted", reason: "membership-removed", now });

    await store.finishRun({ runId: "run-1", status: "idle", now: later(1) });

    expect(await store.getRun("run-1")).toMatchObject({
      status: "aborted",
      abortReason: "membership-removed",
    });
  });

  it("keeps the transcript in checkpoints and reads the newest state", async () => {
    const { store } = await stores();

    await store.appendCheckpoint({
      conversationId: "conversation-1",
      checkpointId: "checkpoint-1",
      parentId: null,
      step: 1,
      state: { messages: [{ role: "user", text: "What is in the doc?" }] },
      now,
    });
    await store.appendCheckpoint({
      conversationId: "conversation-1",
      checkpointId: "checkpoint-2",
      parentId: "checkpoint-1",
      step: 2,
      state: { messages: [{ role: "user", text: "What is in the doc?" }, { role: "assistant" }] },
      now: later(1),
    });

    const latest = await store.latestCheckpoint("conversation-1");

    expect(latest).toMatchObject({
      checkpointId: "checkpoint-2",
      parentId: "checkpoint-1",
      step: 2,
      state: {
        messages: [{ role: "user", text: "What is in the doc?" }, { role: "assistant" }],
      },
    });
  });

  it("reports whether the requesting person still acts in the account", async () => {
    const { store, database } = await stores();

    await database.insert(user).values([
      { id: "user-ada", name: "Ada", email: "ada@example.com", emailVerified: true },
      { id: "user-grace", name: "Grace", email: "grace@example.com", emailVerified: true },
    ]);
    await database.insert(organization).values({ id: "org-1", name: "Orbit", slug: "org-1" });
    await database
      .insert(member)
      .values({ id: "member-1", organizationId: "org-1", userId: "user-ada", role: "member" });

    expect(await store.actorStillValid({ userId: "user-ada", accountId: "user-ada" })).toBe(true);
    expect(await store.actorStillValid({ userId: "user-ada", accountId: "org-1" })).toBe(true);
    expect(await store.actorStillValid({ userId: "user-grace", accountId: "org-1" })).toBe(false);
    expect(await store.actorStillValid({ userId: "user-grace", accountId: "user-grace" })).toBe(
      true,
    );
    expect(await store.actorStillValid({ userId: "user-gone", accountId: "user-gone" })).toBe(
      false,
    );
  });
});
