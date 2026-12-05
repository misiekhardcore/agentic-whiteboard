import type {
  AgentApproval,
  AgentRunStatus,
  ApprovalCard,
  ApprovalKind,
  ApprovalStatus,
} from "@v2/contracts";
import { and, asc, desc, eq, gt, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import type { DatabaseSource } from "./database";
import { resolveDatabase } from "./database";
import { agentApproval, agentRun, member, user, workspace } from "./schema";
import type { AgentApprovalRow, AgentRunRow } from "./schema";

export type AgentDatabase = NodePgDatabase<Record<string, never>>;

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
  accountId: string;
  requestedByUserId: string;
};

export type Usage = { inputTokens: number; outputTokens: number };

export type NewApproval = {
  id: string;
  runId: string;
  conversationId: string;
  toolCallId: string;
  capability: string;
  approval: ApprovalKind;
  /** The full input the commit runs with, run-supplied fields included. */
  input: unknown;
  card: ApprovalCard;
  requestedByUserId: string;
  expiresAt: Date;
};

/**
 * The one conditional update that decides an approval. `decided` is the winner;
 * `stale` is a row that already has an answer or expired; `missing` is an id
 * that is not this run's approval at all.
 */
export type ApprovalDecisionResult =
  | { state: "decided"; approval: AgentApproval }
  | { state: "stale"; approval: AgentApproval }
  | { state: "missing" };

/**
 * Opening a turn answers one of three things: this message opened the run, the
 * same message was already posted (a resend), or another turn in this
 * conversation is still running. The partial unique index makes the third
 * answer a fact of the schema rather than a read-then-write race.
 */
export type OpenRunResult =
  { state: "opened"; run: AgentRun } | { state: "existing"; run: AgentRun } | { state: "busy" };

export type AgentStore = {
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
  /** Writes the terminal state only while the run is still `running`. */
  finishRun(input: {
    runId: string;
    status: Exclude<AgentRunStatus, "running">;
    reason?: string | null;
    now: Date;
  }): Promise<boolean>;
  /**
   * Puts a parked run back in flight so an approval can resume it. It only
   * matches `awaiting_approval`, so a run that was stopped meanwhile stays stopped.
   */
  reopenRun(runId: string, now: Date): Promise<AgentRun | null>;
  addUsage(runId: string, usage: Usage, now: Date): Promise<void>;
  reapExpired(now: Date, graceSeconds?: number): Promise<AgentRun[]>;
  isRunning(runId: string): Promise<boolean>;
  findWorkspace(id: string): Promise<{
    id: string;
    name: string;
    accountId: string;
    docRoomId: string;
    archived: boolean;
  } | null>;
  /** The person's row still exists and they still belong to the account. */
  actorStillValid(input: { userId: string; accountId: string }): Promise<boolean>;
  /**
   * Parks one call. Re-running the node after an interrupt asks for the same
   * `(run, tool call)` again, so the write is idempotent and the original card
   * survives the resume.
   */
  createApproval(input: NewApproval, now: Date): Promise<AgentApproval>;
  getApproval(id: string): Promise<AgentApproval | null>;
  /**
   * The row a parked call was written for, whatever its status. The resume
   * holds the tool call id and the row id is the projection's, so the commit
   * finds its door from the call alone.
   */
  approvalForCall(runId: string, toolCallId: string): Promise<AgentApproval | null>;
  /** Declines with a note this conversation has already been asked to revise. */
  revisionsIn(conversationId: string): Promise<number>;
  pendingApprovals(conversationId: string, now: Date): Promise<AgentApproval[]>;
  decideApproval(input: {
    id: string;
    runId: string;
    conversationId: string;
    status: Exclude<ApprovalStatus, "pending">;
    decidedByUserId: string | null;
    note?: string | null;
    now: Date;
  }): Promise<ApprovalDecisionResult>;
};

export type AgentStores = AgentStore & {
  close(): Promise<void>;
};

function asRun(row: AgentRunRow): AgentRun {
  return { ...row, status: row.status as AgentRunStatus };
}

function asApproval(row: AgentApprovalRow): AgentApproval {
  return {
    ...row,
    approval: row.approval as ApprovalKind,
    status: row.status as ApprovalStatus,
    input: row.input,
    card: row.card as ApprovalCard,
  };
}

/**
 * Row access only. The graph, the lease and the authority rules live in the
 * agent service; this store owns the statements that make them durable.
 */
export function agentStores(database: AgentDatabase): AgentStores {
  const expiryOf = (now: Date, ttlSeconds: number) => new Date(now.getTime() + ttlSeconds * 1_000);

  return {
    async openRun(input, now) {
      // Reap expired runs first so new turns don't get blocked by stale rows.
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
      return run === undefined ? { state: "busy" } : { state: "existing", run: asRun(run) };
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
        .orderBy(desc(agentRun.createdAt))
        .limit(1);
      const row = rows.at(0);
      return row === undefined ? null : asRun(row);
    },

    async latestRunForConversation(conversationId, accountId) {
      const rows = await database
        .select()
        .from(agentRun)
        .where(and(eq(agentRun.conversationId, conversationId), eq(agentRun.accountId, accountId)))
        .orderBy(desc(agentRun.createdAt))
        .limit(1);
      const row = rows.at(0);
      return row === undefined ? null : asRun(row);
    },

    async runsIn(conversationId) {
      const rows = await database
        .select()
        .from(agentRun)
        .where(eq(agentRun.conversationId, conversationId))
        .orderBy(agentRun.createdAt);
      return rows.map(asRun);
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
      // The terminal state is written once: a stop that arrived first is not
      // overwritten by the wrapper that observed the cancellation.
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

      const row = updated.at(0);
      return row === undefined ? null : asRun(row);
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
      // A run that has not yet claimed a lease (freshly opened) gets at
      // least one lease TTL (30s) of grace before being reaped, so the
      // reaper does not retire the turn it just opened.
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

      return reaped.map(asRun);
    },

    async isRunning(runId) {
      const rows = await database
        .select({ status: agentRun.status })
        .from(agentRun)
        .where(eq(agentRun.id, runId))
        .limit(1);
      return rows.at(0)?.status === "running";
    },

    async findWorkspace(id) {
      const rows = await database
        .select({
          id: workspace.id,
          name: workspace.name,
          accountId: workspace.accountId,
          docRoomId: workspace.docRoomId,
          archivedAt: workspace.archivedAt,
        })
        .from(workspace)
        .where(eq(workspace.id, id))
        .limit(1);

      const row = rows.at(0);
      return row === undefined
        ? null
        : {
            id: row.id,
            name: row.name,
            accountId: row.accountId,
            docRoomId: row.docRoomId,
            archived: row.archivedAt !== null,
          };
    },

    async createApproval(input, now) {
      await database
        .insert(agentApproval)
        .values({ ...input, status: "pending", createdAt: now })
        .onConflictDoNothing();

      const rows = await database
        .select()
        .from(agentApproval)
        .where(
          and(eq(agentApproval.runId, input.runId), eq(agentApproval.toolCallId, input.toolCallId)),
        )
        .limit(1);

      const row = rows.at(0);
      if (row === undefined) throw new Error("the approval row could not be written");
      return asApproval(row);
    },

    async getApproval(id) {
      const rows = await database
        .select()
        .from(agentApproval)
        .where(eq(agentApproval.id, id))
        .limit(1);
      const row = rows.at(0);
      return row === undefined ? null : asApproval(row);
    },

    async approvalForCall(runId, toolCallId) {
      const rows = await database
        .select()
        .from(agentApproval)
        .where(and(eq(agentApproval.runId, runId), eq(agentApproval.toolCallId, toolCallId)))
        .limit(1);

      const row = rows.at(0);
      return row === undefined ? null : asApproval(row);
    },

    async revisionsIn(conversationId) {
      // A revise is a decline that carried a note; each one parked its own call,
      // so the rows are the budget the graph used to hold.
      const rows = await database
        .select({ total: sql<number>`count(*)::int` })
        .from(agentApproval)
        .where(
          and(
            eq(agentApproval.conversationId, conversationId),
            eq(agentApproval.status, "rejected"),
            isNotNull(agentApproval.note),
          ),
        );

      return rows.at(0)?.total ?? 0;
    },

    async pendingApprovals(conversationId, now) {
      const rows = await database
        .select()
        .from(agentApproval)
        .where(
          and(
            eq(agentApproval.conversationId, conversationId),
            eq(agentApproval.status, "pending"),
            gt(agentApproval.expiresAt, now),
          ),
        )
        .orderBy(asc(agentApproval.createdAt));

      return rows.map(asApproval);
    },

    async decideApproval({ id, runId, conversationId, status, decidedByUserId, note = null, now }) {
      // One statement decides: the row must still be pending, belong to this run
      // and conversation, and not have expired. Two concurrent answers therefore
      // produce exactly one winner.
      const updated = await database
        .update(agentApproval)
        .set({ status, decidedByUserId, note, decidedAt: now })
        .where(
          and(
            eq(agentApproval.id, id),
            eq(agentApproval.runId, runId),
            eq(agentApproval.conversationId, conversationId),
            eq(agentApproval.status, "pending"),
            gt(agentApproval.expiresAt, now),
          ),
        )
        .returning();

      const decidedRow = updated.at(0);
      if (decidedRow !== undefined) return { state: "decided", approval: asApproval(decidedRow) };

      const existing = await database
        .select()
        .from(agentApproval)
        .where(eq(agentApproval.id, id))
        .limit(1);

      const row = existing.at(0);
      if (row === undefined) return { state: "missing" };
      // Another run's or another thread's approval is not this caller's to
      // answer, so it reads as missing rather than confirming the id exists.
      if (row.runId !== runId || row.conversationId !== conversationId) {
        return { state: "missing" };
      }

      return { state: "stale", approval: asApproval(row) };
    },

    async actorStillValid({ userId, accountId }) {
      // A personal account's id is the person's own, so it has no membership
      // row to read: the person row is the whole answer. An organization
      // account is the membership, read fresh, because a role can be removed
      // while a run waits.
      if (accountId === userId) {
        const people = await database
          .select({ id: user.id })
          .from(user)
          .where(eq(user.id, userId))
          .limit(1);

        return people.length > 0;
      }

      const rows = await database
        .select({ id: member.id })
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(and(eq(member.userId, userId), eq(member.organizationId, accountId)))
        .limit(1);

      return rows.length > 0;
    },

    async close() {
      // A store built from a shared handle never closes the caller's pool.
    },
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
