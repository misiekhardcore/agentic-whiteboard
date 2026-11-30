import { and, desc, eq, isNull, lt, or } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { agentCheckpoint, agentRun, member, user, workspace } from "./schema";
import type { AgentCheckpointRow, AgentRunRow } from "./schema";

/** The slice of a Drizzle database the agent read/write needs. */
export type AgentDatabase = NodePgDatabase<Record<string, never>>;

/** A run row's terminal state; `running` is the only live one. */
export type AgentRunStatus = "running" | "idle" | "interrupted" | "stopped" | "aborted" | "failed";

export type AgentRun = {
  id: string;
  conversationId: string;
  messageId: string;
  workspaceId: string | null;
  accountId: string;
  requestedByUserId: string;
  status: AgentRunStatus;
  abortReason: string | null;
  leaseHolder: string | null;
  leaseExpiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type AgentCheckpoint = {
  conversationId: string;
  checkpointId: string;
  parentId: string | null;
  step: number;
  state: unknown;
  createdAt: Date;
};

export type NewRun = {
  id: string;
  conversationId: string;
  messageId: string;
  workspaceId: string | null;
  accountId: string;
  requestedByUserId: string;
};

/**
 * Opening a turn answers one of three things: this message opened the run, the
 * same message was already posted (the resend)', or another turn in this
 * conversation is still running. The partial unique index makes the third
 * answer a fact of the schema rather than a read-then-write race.
 */
export type OpenRunResult =
  { state: "opened"; run: AgentRun } | { state: "existing"; run: AgentRun } | { state: "busy" };

export type AgentStores = {
  openRun(input: NewRun, now: Date): Promise<OpenRunResult>;
  getRun(id: string): Promise<AgentRun | null>;
  latestRun(conversationId: string): Promise<AgentRun | null>;
  latestRunForConversation(conversationId: string, accountId: string): Promise<AgentRun | null>;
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
  }): Promise<void>;
  reapExpired(now: Date, graceSeconds?: number): Promise<AgentRun[]>;
  /** True while the run is still the live one, false once a person stopped it. */
  isRunning(runId: string): Promise<boolean>;
  appendCheckpoint(input: {
    conversationId: string;
    checkpointId: string;
    parentId: string | null;
    step: number;
    state: unknown;
    now: Date;
  }): Promise<void>;
  latestCheckpoint(conversationId: string): Promise<AgentCheckpoint | null>;
  findWorkspace(id: string): Promise<{
    id: string;
    name: string;
    accountId: string;
    docRoomId: string;
    archived: boolean;
  } | null>;
  /** The person's row still exists and they still act in the account. */
  actorStillValid(input: { userId: string; accountId: string }): Promise<boolean>;
};

export type AgentStore = AgentStores & {
  close(): Promise<void>;
};

function asRun(row: AgentRunRow): AgentRun {
  return { ...row, status: row.status as AgentRunStatus };
}

function asCheckpoint(row: AgentCheckpointRow): AgentCheckpoint {
  return row;
}

/**
 * Row access only. The graph, the lease and the abort rules live in the agent
 * service; this store owns the statements that make them durable.
 */
export function agentStores(database: AgentDatabase): AgentStores {
  const expiryOf = (now: Date, ttlSeconds: number) => new Date(now.getTime() + ttlSeconds * 1_000);

  return {
    async openRun(input, now) {
      const inserted = await database
        .insert(agentRun)
        .values({
          id: input.id,
          conversationId: input.conversationId,
          messageId: input.messageId,
          workspaceId: input.workspaceId,
          accountId: input.accountId,
          requestedByUserId: input.requestedByUserId,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .returning();

      const opened = inserted.at(0);
      if (opened !== undefined) return { state: "opened", run: asRun(opened) };

      const existing = await database
        .select()
        .from(agentRun)
        .where(
          and(
            eq(agentRun.conversationId, input.conversationId),
            eq(agentRun.messageId, input.messageId),
          ),
        )
        .limit(1);

      const run = existing.at(0);
      if (run !== undefined) return { state: "existing", run: asRun(run) };

      return { state: "busy" };
    },

    async getRun(id) {
      const rows = await database.select().from(agentRun).where(eq(agentRun.id, id)).limit(1);
      const row = rows.at(0);
      return row === undefined ? null : asRun(row);
    },

    async latestRun(conversationId) {
      const rows = await database
        .select()
        .from(agentRun)
        .where(eq(agentRun.conversationId, conversationId))
        .orderBy(desc(agentRun.createdAt), desc(agentRun.id))
        .limit(1);

      const row = rows.at(0);
      return row === undefined ? null : asRun(row);
    },

    async latestRunForConversation(conversationId, accountId) {
      const rows = await database
        .select()
        .from(agentRun)
        .where(and(eq(agentRun.conversationId, conversationId), eq(agentRun.accountId, accountId)))
        .orderBy(desc(agentRun.createdAt), desc(agentRun.id))
        .limit(1);

      const row = rows.at(0);
      return row === undefined ? null : asRun(row);
    },

    async runsIn(conversationId) {
      const rows = await database
        .select()
        .from(agentRun)
        .where(eq(agentRun.conversationId, conversationId))
        .orderBy(agentRun.createdAt, agentRun.id);

      return rows.map(asRun);
    },

    async claimLease({ runId, holder, now, ttlSeconds }) {
      const rows = await database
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

      return rows.length === 1;
    },

    async heartbeat({ runId, holder, now, ttlSeconds }) {
      const rows = await database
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

      return rows.length === 1;
    },

    async releaseLease(runId, holder) {
      await database
        .update(agentRun)
        .set({ leaseHolder: null, leaseExpiresAt: null })
        .where(
          and(
            eq(agentRun.id, runId),
            eq(agentRun.status, "running"),
            eq(agentRun.leaseHolder, holder),
          ),
        );
    },

    async finishRun({ runId, status, reason = null, now }) {
      await database
        .update(agentRun)
        .set({
          status,
          abortReason: reason,
          leaseHolder: null,
          leaseExpiresAt: null,
          updatedAt: now,
        })
        .where(and(eq(agentRun.id, runId), eq(agentRun.status, "running")));
    },

    async reapExpired(now, graceSeconds = 60) {
      const claimDeadline = new Date(now.getTime() - graceSeconds * 1_000);

      const rows = await database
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
              lt(agentRun.leaseExpiresAt, now),
              and(isNull(agentRun.leaseExpiresAt), lt(agentRun.createdAt, claimDeadline)),
            ),
          ),
        )
        .returning();

      return rows.map(asRun);
    },

    async isRunning(runId) {
      const rows = await database
        .select({ status: agentRun.status })
        .from(agentRun)
        .where(eq(agentRun.id, runId))
        .limit(1);

      return rows.at(0)?.status === "running";
    },

    async appendCheckpoint(input) {
      await database
        .insert(agentCheckpoint)
        .values({
          conversationId: input.conversationId,
          checkpointId: input.checkpointId,
          parentId: input.parentId,
          step: input.step,
          state: input.state,
          createdAt: input.now,
        })
        .onConflictDoNothing();
    },

    async latestCheckpoint(conversationId) {
      const rows = await database
        .select()
        .from(agentCheckpoint)
        .where(eq(agentCheckpoint.conversationId, conversationId))
        .orderBy(desc(agentCheckpoint.step), desc(agentCheckpoint.createdAt))
        .limit(1);

      const row = rows.at(0);
      return row === undefined ? null : asCheckpoint(row);
    },

    async findWorkspace(id) {
      const rows = await database.select().from(workspace).where(eq(workspace.id, id)).limit(1);

      const row = rows.at(0);
      if (row === undefined) return null;

      return {
        id: row.id,
        name: row.name,
        accountId: row.accountId,
        docRoomId: row.docRoomId,
        archived: row.archivedAt !== null,
      };
    },

    async actorStillValid({ userId, accountId }) {
      const person = await database
        .select({ id: user.id })
        .from(user)
        .where(eq(user.id, userId))
        .limit(1);

      if (person.length === 0) return false;
      if (accountId === userId) return true;

      const membership = await database
        .select({ id: member.id })
        .from(member)
        .where(and(eq(member.organizationId, accountId), eq(member.userId, userId)))
        .limit(1);

      return membership.length === 1;
    },
  };
}

/** The stores over a pool the process owns; `close` ends the pool. */
export function createAgentStore(source: DatabaseSource): AgentStore {
  const { database, pool } = resolveDatabase(source);

  return { ...agentStores(database), close: () => pool.end() };
}
