import { beforeEach, describe, expect, it } from "vitest";

import { agentStores } from "./agent-store";
import type { AgentDatabase, AgentStores } from "./agent-store";
import { member, organization, user, workspace } from "./schema";
import { migrateTestDatabase, testClient } from "./test-support/database";
import type { TestDatabase } from "./test-support/database";

let client: ReturnType<typeof testClient>;
let database: TestDatabase;
let store: AgentStores;

const NOW = new Date("2026-11-30T12:00:00Z");

const run = {
  id: "run-1",
  conversationId: "workspace:ws-1:user:user-ada",
  messageId: "message-1",
  workspaceId: "ws-1",
  memberId: "member-1",
  requestedByUserId: "user-ada",
};

beforeEach(async () => {
  client = testClient();
  database = await migrateTestDatabase(client);

  await database.insert(user).values([
    { id: "user-ada", name: "Ada", email: "ada@example.com" },
    { id: "user-grace", name: "Grace", email: "grace@example.com" },
  ]);
  await database
    .insert(organization)
    .values({ id: "org-1", name: "Analytical", slug: "analytical" });
  await database.insert(member).values([
    { id: "member-1", organizationId: "org-1", userId: "user-ada", role: "owner" },
    { id: "member-2", organizationId: "org-1", userId: "user-grace", role: "member" },
  ]);
  await database.insert(workspace).values({
    id: "ws-1",
    organizationId: "org-1",
    name: "Brief",
    docRoomId: "room-1",
  });
  await database.insert(workspace).values({
    id: "ws-2",
    organizationId: "org-1",
    name: "Second",
    docRoomId: "room-2",
  });

  store = agentStores(database as unknown as AgentDatabase);
});

describe("the agent run store", () => {
  it("opens one run per message identity and answers a resend with the same row", async () => {
    const first = await store.openRun(run, NOW);
    expect(first.state).toBe("opened");
    expect(first).toMatchObject({
      run: { memberId: "member-1", organizationId: "org-1" },
    });

    const resend = await store.openRun({ ...run, id: "run-other" }, NOW);
    expect(resend).toMatchObject({ state: "existing", run: { id: "run-1" } });

    const rows = await store.runsIn(run.conversationId);
    expect(rows).toHaveLength(1);
  });

  it("refuses a second live turn in the same conversation", async () => {
    await store.openRun(run, NOW);

    const concurrent = await store.openRun(
      { ...run, id: "run-2", messageId: "message-2" },
      new Date(NOW.getTime() + 1_000),
    );

    expect(concurrent).toEqual({ state: "busy" });
  });

  it("lets a new turn open once the previous one reached a terminal state", async () => {
    await store.openRun(run, NOW);
    await store.finishRun({ runId: "run-1", status: "idle", now: NOW });

    const next = await store.openRun(
      { ...run, id: "run-2", messageId: "message-2" },
      new Date(NOW.getTime() + 1_000),
    );

    expect(next.state).toBe("opened");
  });

  it("keeps the first terminal state when a stop beats the wrapper", async () => {
    await store.openRun(run, NOW);
    await store.finishRun({
      runId: "run-1",
      status: "stopped",
      reason: "stopped-by-person",
      now: NOW,
    });

    const overwritten = await store.finishRun({
      runId: "run-1",
      status: "failed",
      reason: "model-error",
      now: NOW,
    });

    expect(overwritten).toBe(false);
    await expect(store.getRun("run-1")).resolves.toMatchObject({
      status: "stopped",
      abortReason: "stopped-by-person",
    });
  });

  it("claims a lease once and renews it only for its holder", async () => {
    await store.openRun(run, NOW);

    await expect(
      store.claimLease({ runId: "run-1", holder: "agent-a", now: NOW, ttlSeconds: 30 }),
    ).resolves.toBe(true);
    await expect(
      store.claimLease({ runId: "run-1", holder: "agent-b", now: NOW, ttlSeconds: 30 }),
    ).resolves.toBe(false);

    await expect(
      store.heartbeat({
        runId: "run-1",
        holder: "agent-b",
        now: new Date(NOW.getTime() + 10_000),
        ttlSeconds: 30,
      }),
    ).resolves.toBe(false);

    await store.releaseLease("run-1", "agent-a");
    await expect(
      store.claimLease({
        runId: "run-1",
        holder: "agent-b",
        now: new Date(NOW.getTime() + 20_000),
        ttlSeconds: 30,
      }),
    ).resolves.toBe(true);
  });

  it("records an interrupted run once its lease expires", async () => {
    await store.openRun(run, NOW);
    await store.claimLease({ runId: "run-1", holder: "agent-a", now: NOW, ttlSeconds: 30 });

    const early = await store.reapExpired(new Date(NOW.getTime() + 10_000));
    expect(early).toEqual([]);

    const reaped = await store.reapExpired(new Date(NOW.getTime() + 31_000));
    expect(reaped.map((reapedRun) => reapedRun.id)).toEqual(["run-1"]);
    await expect(store.getRun("run-1")).resolves.toMatchObject({
      status: "interrupted",
      abortReason: "lease-expired",
      leaseHolder: null,
    });
  });

  it("reaps a run that was opened but never claimed", async () => {
    await store.openRun(run, NOW);

    const reaped = await store.reapExpired(new Date(NOW.getTime() + 60_000));

    expect(reaped.map((reapedRun) => reapedRun.id)).toEqual(["run-1"]);
  });

  it("sums each model call's usage onto the row", async () => {
    await store.openRun(run, NOW);

    await store.addUsage("run-1", { inputTokens: 12, outputTokens: 5 }, NOW);
    await store.addUsage("run-1", { inputTokens: 8, outputTokens: 20 }, NOW);

    await expect(store.getRun("run-1")).resolves.toMatchObject({
      memberId: "member-1",
      inputTokens: 20,
      outputTokens: 25,
    });
  });

  it("reads the run's membership fresh for the authority check", async () => {
    await expect(store.actorStillValid("member-1")).resolves.toBe(true);
    await expect(store.actorStillValid("member-2")).resolves.toBe(true);
    await expect(store.actorStillValid("member-missing")).resolves.toBe(false);
  });

  it("scopes the latest run for a conversation to its owning membership", async () => {
    await store.openRun(run, NOW);

    await expect(
      store.latestRunForConversation(run.conversationId, "member-1"),
    ).resolves.toMatchObject({ id: "run-1", organizationId: "org-1" });
    await expect(
      store.latestRunForConversation(run.conversationId, "member-2"),
    ).resolves.toBeNull();
  });

  it("reopens a failed run only for its owning membership", async () => {
    await store.openRun(run, NOW);
    await store.finishRun({ runId: "run-1", status: "failed", now: NOW });

    await expect(
      store.reopenFailedRun({
        conversationId: run.conversationId,
        messageId: run.messageId,
        memberId: "member-2",
        now: NOW,
      }),
    ).resolves.toBeNull();
    await expect(
      store.reopenFailedRun({
        conversationId: run.conversationId,
        messageId: run.messageId,
        memberId: "member-1",
        now: NOW,
      }),
    ).resolves.toMatchObject({ id: "run-1", status: "running" });
  });

  it("cascades a workspace's runs when the workspace is deleted", async () => {
    await store.openRun(run, NOW);
    await client.exec("DELETE FROM \"workspace\" WHERE id = 'ws-1'");

    const rows = await client.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM "agent_run"',
    );
    expect(rows.rows[0]?.count).toBe(0);
  });
});
