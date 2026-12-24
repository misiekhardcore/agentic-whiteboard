import type { AgentRunStatus } from "@v2/contracts";
import { isAgentRunStatus } from "@v2/contracts";
import { and, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import type { DatabaseSource } from "./database";
import { resolveDatabase } from "./database";
import { agentRun, member, user } from "./schema";
import type { AgentRunRow } from "./schema";

export type AgentDatabase = NodePgDatabase<Record<string, unknown>>;

export type AgentRun = {
  id: string;
  conversationId: string;
  messageId: string;
  workspaceId: string | null;
  organizationId: string;
  memberId: string;
  userId: string;
  status: AgentRunStatus;
  abortReason: string | null;
  leaseHolder: string | null;
  leaseExpiresAt: Date | null;
  inputTokens: number;
  outputTokens: number;
  createdAt: Date;
  updatedAt: Date;
};

export type NewRun = {
  id: string;
  conversationId: string;
  messageId: string;
  workspaceId: string | null;
  memberId: string;
  userId: string;
};

export type Usage = { inputTokens: number; outputTokens: number };

export type OpenRunResult =
  { state: "opened"; run: AgentRun } | { state: "existing"; run: AgentRun } | { state: "busy" };

export type AgentStore = {
  openRun(input: NewRun, now: Date): Promise<OpenRunResult>;
  getRun(id: string): Promise<AgentRun | null>;
  latestRun(conversationId: string): Promise<AgentRun | null>;
  latestRunForConversation(conversationId: string, memberId: string): Promise<AgentRun | null>;
  runsIn(conversationId: string): Promise<AgentRun[]>;
  claimLease(input: {
    runId: string;
    holder: string;
    now: Date;
    ttlSeconds: number;
  }): Promise<boolean>;
  heartbeat(input: {
    runId: string;
    holder: string;
    now: Date;
    ttlSeconds: number;
  }): Promise<boolean>;
  releaseLease(runId: string, holder: string): Promise<void>;
  finishRun(input: {
    runId: string;
    status: Exclude<AgentRunStatus, "running">;
    reason?: string | null;
    now: Date;
  }): Promise<boolean>;
  reopenRun(runId: string, now: Date): Promise<AgentRun | null>;
  reopenFailedRun(input: {
    conversationId: string;
    messageId: string;
    memberId: string;
    now: Date;
  }): Promise<AgentRun | null>;
  addUsage(runId: string, usage: Usage, now: Date): Promise<void>;
  reapExpired(now: Date, graceSeconds?: number): Promise<AgentRun[]>;
  isRunning(runId: string): Promise<boolean>;
  actorStillValid(memberId: string): Promise<boolean>;
};

export type AgentStores = AgentStore & {
  close(): Promise<void>;
};

function statusOf(row: AgentRunRow): AgentRunStatus {
  if (!isAgentRunStatus(row.status)) {
    throw new Error(`The run ${row.id} has no known status.`);
  }
  return row.status;
}

function asRun(row: AgentRunRow, organizationId: string): AgentRun {
  return {
    id: row.id,
    conversationId: row.conversationId,
    messageId: row.messageId,
    workspaceId: row.workspaceId,
    organizationId,
    memberId: row.memberId,
    userId: row.userId,
    status: statusOf(row),
    abortReason: row.abortReason,
    leaseHolder: row.leaseHolder,
    leaseExpiresAt: row.leaseExpiresAt,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function agentStores(database: AgentDatabase): AgentStores {
  const expiryOf = (now: Date, ttlSeconds: number) => new Date(now.getTime() + ttlSeconds * 1_000);

  async function withOrganizations(rows: AgentRunRow[]): Promise<AgentRun[]> {
    const memberIds = [...new Set(rows.map((row) => row.memberId))];
    if (memberIds.length === 0) return [];

    const memberships = await database
      .select({ id: member.id, organizationId: member.organizationId })
      .from(member)
      .where(inArray(member.id, memberIds));
    const organizationByMember = new Map(
      memberships.map((membership) => [membership.id, membership.organizationId]),
    );

    return rows.map((row) => {
      const organizationId = organizationByMember.get(row.memberId);
      if (organizationId === undefined) {
        throw new Error(`The run ${row.id} has no membership.`);
      }
      return asRun(row, organizationId);
    });
  }

  function selectRuns() {
    return database
      .select({ run: agentRun, organizationId: member.organizationId })
      .from(agentRun)
      .innerJoin(member, eq(member.id, agentRun.memberId));
  }

  return {
    async openRun(input, now) {
      const graceSeconds = 60;
      const cutoff = new Date(now.getTime() - graceSeconds * 1_000);
      const noLeaseCutoff = new Date(now.getTime() - Math.max(graceSeconds, 30) * 1_000);
      void database
        .update(agentRun)
        .set({
          status: "interrupted",
          abortReason: "lease-expired",
          leaseHolder: null,
          leaseExpiresAt: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(agentRun.status, "running"),
            or(
              lt(agentRun.leaseExpiresAt, cutoff),
              and(isNull(agentRun.leaseExpiresAt), lt(agentRun.createdAt, noLeaseCutoff)),
            ),
          ),
        )
        .catch(() => undefined);
      const inserted = await database
        .insert(agentRun)
        .values({ ...input, createdAt: now, updatedAt: now })
        .onConflictDoNothing()
        .returning();

      const opened = inserted.at(0);
      if (opened !== undefined) {
        const [run] = await withOrganizations([opened]);
        if (run === undefined) throw new Error(`The run ${opened.id} has no membership.`);
        return { state: "opened", run };
      }

      const existing = await selectRuns()
        .where(
          and(
            eq(agentRun.conversationId, input.conversationId),
            eq(agentRun.messageId, input.messageId),
          ),
        )
        .limit(1);

      const row = existing.at(0);
      return row === undefined
        ? { state: "busy" }
        : { state: "existing", run: asRun(row.run, row.organizationId) };
    },

    async getRun(id) {
      const rows = await selectRuns().where(eq(agentRun.id, id)).limit(1);
      const row = rows.at(0);
      return row === undefined ? null : asRun(row.run, row.organizationId);
    },

    async latestRun(conversationId) {
      const rows = await selectRuns()
        .where(eq(agentRun.conversationId, conversationId))
        .orderBy(desc(agentRun.createdAt))
        .limit(1);
      const row = rows.at(0);
      return row === undefined ? null : asRun(row.run, row.organizationId);
    },

    async latestRunForConversation(conversationId, memberId) {
      const rows = await selectRuns()
        .where(and(eq(agentRun.conversationId, conversationId), eq(agentRun.memberId, memberId)))
        .orderBy(desc(agentRun.createdAt))
        .limit(1);
      const row = rows.at(0);
      return row === undefined ? null : asRun(row.run, row.organizationId);
    },

    async runsIn(conversationId) {
      const rows = await selectRuns()
        .where(eq(agentRun.conversationId, conversationId))
        .orderBy(agentRun.createdAt);
      return rows.map((row) => asRun(row.run, row.organizationId));
    },

    async claimLease({ runId, holder, now, ttlSeconds }) {
      const updated = await database
        .update(agentRun)
        .set({ leaseHolder: holder, leaseExpiresAt: expiryOf(now, ttlSeconds), updatedAt: now })
        .where(
          and(
            eq(agentRun.id, runId),
            eq(agentRun.status, "running"),
            or(isNull(agentRun.leaseHolder), lt(agentRun.leaseExpiresAt, now)),
          ),
        )
        .returning({ id: agentRun.id });

      return updated.length > 0;
    },

    async heartbeat({ runId, holder, now, ttlSeconds }) {
      const updated = await database
        .update(agentRun)
        .set({ leaseExpiresAt: expiryOf(now, ttlSeconds), updatedAt: now })
        .where(
          and(
            eq(agentRun.id, runId),
            eq(agentRun.status, "running"),
            eq(agentRun.leaseHolder, holder),
          ),
        )
        .returning({ id: agentRun.id });

      return updated.length > 0;
    },

    async releaseLease(runId, holder) {
      await database
        .update(agentRun)
        .set({ leaseHolder: null, leaseExpiresAt: null })
        .where(and(eq(agentRun.id, runId), eq(agentRun.leaseHolder, holder)));
    },

    async finishRun({ runId, status, reason = null, now }) {
      const updated = await database
        .update(agentRun)
        .set({ status, abortReason: reason, updatedAt: now })
        .where(and(eq(agentRun.id, runId), eq(agentRun.status, "running")))
        .returning({ id: agentRun.id });

      return updated.length > 0;
    },

    async reopenRun(runId, now) {
      const updated = await database
        .update(agentRun)
        .set({ status: "running", abortReason: null, updatedAt: now })
        .where(and(eq(agentRun.id, runId), eq(agentRun.status, "awaiting_approval")))
        .returning();

      return (await withOrganizations(updated)).at(0) ?? null;
    },

    async reopenFailedRun({ conversationId, messageId, memberId, now }) {
      const updated = await database
        .update(agentRun)
        .set({ status: "running", abortReason: null, updatedAt: now })
        .where(
          and(
            eq(agentRun.conversationId, conversationId),
            eq(agentRun.messageId, messageId),
            eq(agentRun.memberId, memberId),
            eq(agentRun.status, "failed"),
          ),
        )
        .returning();

      return (await withOrganizations(updated)).at(0) ?? null;
    },

    async addUsage(runId, usage, now) {
      await database
        .update(agentRun)
        .set({
          inputTokens: sql`${agentRun.inputTokens} + ${usage.inputTokens}`,
          outputTokens: sql`${agentRun.outputTokens} + ${usage.outputTokens}`,
          updatedAt: now,
        })
        .where(eq(agentRun.id, runId));
    },

    async reapExpired(now, graceSeconds = 0) {
      const cutoff = new Date(now.getTime() - graceSeconds * 1_000);
      const noLeaseCutoff = new Date(now.getTime() - Math.max(graceSeconds, 30) * 1_000);

      const reaped = await database
        .update(agentRun)
        .set({
          status: "interrupted",
          abortReason: "lease-expired",
          leaseHolder: null,
          leaseExpiresAt: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(agentRun.status, "running"),
            or(
              lt(agentRun.leaseExpiresAt, cutoff),
              and(isNull(agentRun.leaseExpiresAt), lt(agentRun.createdAt, noLeaseCutoff)),
            ),
          ),
        )
        .returning();

      return withOrganizations(reaped);
    },

    async isRunning(runId) {
      const rows = await database
        .select({ status: agentRun.status })
        .from(agentRun)
        .where(eq(agentRun.id, runId))
        .limit(1);
      return rows.at(0)?.status === "running";
    },

    async actorStillValid(memberId) {
      const rows = await database
        .select({ id: member.id })
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(and(eq(member.id, memberId), isNull(member.revokedAt)))
        .limit(1);

      return rows.length > 0;
    },

    async close() {},
  };
}

export function createAgentStore(source: DatabaseSource): AgentStores {
  const { database, pool } = resolveDatabase(source);
  const owned = typeof source === "string";
  const store = agentStores(database);

  return {
    ...store,
    close: async () => {
      if (owned) await pool.end();
    },
  };
}
