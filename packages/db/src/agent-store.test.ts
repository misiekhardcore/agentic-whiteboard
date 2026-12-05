import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { agentStores } from "./agent-store";
import type { AgentDatabase, AgentStores } from "./agent-store";
import { member, organization, user, workspace } from "./schema";

const clients: PGlite[] = [];
let client: PGlite;
let store: AgentStores;

const NOW = new Date("2026-11-30T12:00:00Z");

const run = {
  id: "run-1",
  conversationId: "workspace:ws-1:user:user-ada",
  messageId: "message-1",
  workspaceId: "ws-1",
  accountId: "org-1",
  requestedByUserId: "user-ada",
};

beforeEach(async () => {
  client = new PGlite();
  clients.push(client);
  const database = drizzle(client);

  await migrate(database, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });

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
    accountId: "org-1",
    name: "Brief",
    docRoomId: "room-1",
  });
  await database.insert(workspace).values({
    id: "ws-2",
    accountId: "org-1",
    name: "Second",
    docRoomId: "room-2",
  });

  store = agentStores(database as unknown as AgentDatabase);
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((open) => open.close()));
});

describe("the agent run store", () => {
  it("opens one run per message identity and answers a resend with the same row", async () => {
    const first = await store.openRun(run, NOW);
    expect(first.state).toBe("opened");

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
      inputTokens: 20,
      outputTokens: 25,
    });
  });

  it("reads the person's membership fresh for the authority check", async () => {
    await expect(store.actorStillValid({ userId: "user-ada", accountId: "org-1" })).resolves.toBe(
      true,
    );
    await expect(store.actorStillValid({ userId: "user-grace", accountId: "org-2" })).resolves.toBe(
      false,
    );
  });

  it("accepts a person in their personal account, which has no membership row", async () => {
    await expect(
      store.actorStillValid({ userId: "user-ada", accountId: "user-ada" }),
    ).resolves.toBe(true);
    await expect(
      store.actorStillValid({ userId: "user-ada", accountId: "user-grace" }),
    ).resolves.toBe(false);
    await expect(
      store.actorStillValid({ userId: "user-missing", accountId: "user-missing" }),
    ).resolves.toBe(false);
  });

  it("reads the workspace row the capability authorizes against", async () => {
    await expect(store.findWorkspace("ws-2")).resolves.toEqual({
      id: "ws-2",
      name: "Second",
      accountId: "org-1",
      docRoomId: "room-2",
      archived: false,
    });
    await expect(store.findWorkspace("ws-missing")).resolves.toBeNull();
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

describe("the agent approval store", () => {
  const approval = {
    id: "approval-1",
    runId: "run-1",
    conversationId: run.conversationId,
    toolCallId: "call-1",
    capability: "workspace.archive",
    approval: "always" as const,
    input: { workspaceId: "ws-1" },
    card: { title: "Archive workspace", target: "Brief", consequence: "Everyone goes read-only." },
    requestedByUserId: "user-ada",
    expiresAt: new Date(NOW.getTime() + 3_600_000),
  };

  async function opened(): Promise<void> {
    await store.openRun(run, NOW);
  }

  it("parks one row per tool call when the node re-runs after the interrupt", async () => {
    await opened();

    const first = await store.createApproval(approval, NOW);
    const again = await store.createApproval(
      { ...approval, id: "approval-other" },
      new Date(NOW.getTime() + 1_000),
    );

    expect(first.id).toBe("approval-1");
    expect(again.id).toBe("approval-1");

    const rows = await client.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM "agent_approval"',
    );
    expect(rows.rows[0]?.count).toBe(1);
  });

  it("lists only this conversation's live pending cards", async () => {
    await opened();
    await store.createApproval(approval, NOW);
    await store.createApproval(
      {
        ...approval,
        id: "approval-expired",
        toolCallId: "call-2",
        expiresAt: new Date(NOW.getTime() - 1_000),
      },
      NOW,
    );
    await store.createApproval(
      { ...approval, id: "approval-elsewhere", conversationId: "another-thread" },
      NOW,
    );

    const pending = await store.pendingApprovals(run.conversationId, NOW);

    expect(pending.map((row) => row.id)).toEqual(["approval-1"]);
    expect(pending[0]?.status).toBe("pending");
  });

  it("decides once: a second answer is stale and changes nothing", async () => {
    await opened();
    await store.createApproval(approval, NOW);

    const first = await store.decideApproval({
      id: "approval-1",
      runId: "run-1",
      conversationId: run.conversationId,
      status: "approved",
      decidedByUserId: "user-grace",
      now: NOW,
    });
    const second = await store.decideApproval({
      id: "approval-1",
      runId: "run-1",
      conversationId: run.conversationId,
      status: "rejected",
      decidedByUserId: "user-ada",
      note: "Second thoughts.",
      now: new Date(NOW.getTime() + 1_000),
    });

    expect(first.state).toBe("decided");
    expect(second.state).toBe("stale");
    await expect(store.getApproval("approval-1")).resolves.toMatchObject({
      status: "approved",
      decidedByUserId: "user-grace",
      note: null,
    });
  });

  it("refuses another run's or another thread's approval", async () => {
    await opened();
    await store.createApproval(approval, NOW);

    const otherRun = await store.decideApproval({
      id: "approval-1",
      runId: "run-2",
      conversationId: run.conversationId,
      status: "approved",
      decidedByUserId: "user-grace",
      now: NOW,
    });
    const otherThread = await store.decideApproval({
      id: "approval-1",
      runId: "run-1",
      conversationId: "another-thread",
      status: "approved",
      decidedByUserId: "user-grace",
      now: NOW,
    });

    expect(otherRun.state).toBe("missing");
    expect(otherThread.state).toBe("missing");
    await expect(store.getApproval("approval-1")).resolves.toMatchObject({ status: "pending" });
  });

  it("refuses a decision that arrives after the card expired", async () => {
    await opened();
    await store.createApproval(approval, NOW);

    const late = await store.decideApproval({
      id: "approval-1",
      runId: "run-1",
      conversationId: run.conversationId,
      status: "approved",
      decidedByUserId: "user-grace",
      now: new Date(NOW.getTime() + 3_600_001),
    });

    expect(late.state).toBe("stale");
    await expect(store.getApproval("approval-1")).resolves.toMatchObject({ status: "pending" });
  });

  it("finds the row a resumed call was parked for, whatever its status", async () => {
    await opened();
    await store.createApproval(approval, NOW);
    await store.decideApproval({
      id: "approval-1",
      runId: "run-1",
      conversationId: run.conversationId,
      status: "approved",
      decidedByUserId: "user-grace",
      now: NOW,
    });

    await expect(store.approvalForCall("run-1", "call-1")).resolves.toMatchObject({
      id: "approval-1",
      status: "approved",
      decidedByUserId: "user-grace",
    });
    await expect(store.approvalForCall("run-1", "call-other")).resolves.toBeNull();
    await expect(store.approvalForCall("run-2", "call-1")).resolves.toBeNull();
  });

  it("counts the declines that carried a note, which is the revise budget", async () => {
    await opened();
    for (const [id, toolCallId] of [
      ["approval-1", "call-1"],
      ["approval-2", "call-2"],
      ["approval-3", "call-3"],
    ] as const) {
      await store.createApproval({ ...approval, id, toolCallId }, NOW);
    }

    await expect(store.revisionsIn(run.conversationId)).resolves.toBe(0);

    const decide = (id: string, status: "approved" | "rejected", note: string | null) =>
      store.decideApproval({
        id,
        runId: "run-1",
        conversationId: run.conversationId,
        status,
        decidedByUserId: "user-ada",
        note,
        now: NOW,
      });

    await decide("approval-1", "rejected", "A different change, please.");
    // A plain rejection is not a revise, and an approval is not either.
    await decide("approval-2", "rejected", null);
    await decide("approval-3", "approved", null);

    await expect(store.revisionsIn(run.conversationId)).resolves.toBe(1);
  });

  it("cascades its approvals with the run they belong to", async () => {
    await opened();
    await store.createApproval(approval, NOW);

    await client.exec("DELETE FROM \"agent_run\" WHERE id = 'run-1'");

    const rows = await client.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM "agent_approval"',
    );
    expect(rows.rows[0]?.count).toBe(0);
  });
});
