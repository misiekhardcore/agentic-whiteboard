import type { AgentApproval } from "@v2/contracts";
import type { AgentRun, AgentStores, OpenRunResult, Usage } from "@v2/db";

/**
 * The service's view of its rows, in memory. The HTTP tests exercise the
 * surface and the graph's composition; the SQL store is tested against PGlite
 * in `@v2/db`.
 */
export function memoryAgentStore(options: { member?: boolean } = {}) {
  const runs = new Map<string, AgentRun>();
  const approvals = new Map<string, AgentApproval>();
  let membership = options.member ?? true;

  const store: AgentStores = {
    openRun: (): Promise<OpenRunResult> => Promise.reject(new Error("not used by the agent")),
    getRun: (id) => Promise.resolve(runs.get(id) ?? null),
    latestRun: (conversationId) => {
      const match = [...runs.values()]
        .filter((run) => run.conversationId === conversationId)
        .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
        .at(0);
      return Promise.resolve(match ?? null);
    },
    latestRunForConversation: (conversationId, accountId) => {
      const match = [...runs.values()]
        .filter((run) => run.conversationId === conversationId && run.accountId === accountId)
        .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
        .at(0);
      return Promise.resolve(match ?? null);
    },
    runsIn: (conversationId) =>
      Promise.resolve([...runs.values()].filter((run) => run.conversationId === conversationId)),
    claimLease: ({ runId, holder, now, ttlSeconds }) => {
      const run = runs.get(runId);
      if (run === undefined || run.status !== "running") return Promise.resolve(false);
      if (run.leaseHolder !== null) return Promise.resolve(false);
      runs.set(runId, {
        ...run,
        leaseHolder: holder,
        leaseExpiresAt: new Date(now.getTime() + ttlSeconds * 1_000),
      });
      return Promise.resolve(true);
    },
    heartbeat: ({ runId, holder, now, ttlSeconds }) => {
      const run = runs.get(runId);
      if (run === undefined || run.status !== "running" || run.leaseHolder !== holder) {
        return Promise.resolve(false);
      }
      runs.set(runId, { ...run, leaseExpiresAt: new Date(now.getTime() + ttlSeconds * 1_000) });
      return Promise.resolve(true);
    },
    releaseLease: (runId, holder) => {
      const run = runs.get(runId);
      if (run === undefined || run.leaseHolder !== holder) return Promise.resolve();
      runs.set(runId, { ...run, leaseHolder: null, leaseExpiresAt: null });
      return Promise.resolve();
    },
    finishRun: ({ runId, status, reason = null, now }) => {
      const run = runs.get(runId);
      if (run === undefined || run.status !== "running") return Promise.resolve(false);
      runs.set(runId, {
        ...run,
        status,
        abortReason: reason,
        leaseHolder: null,
        leaseExpiresAt: null,
        updatedAt: now,
      });
      return Promise.resolve(true);
    },
    addUsage: (runId, usage: Usage) => {
      const run = runs.get(runId);
      if (run === undefined) return Promise.resolve();
      runs.set(runId, {
        ...run,
        inputTokens: run.inputTokens + usage.inputTokens,
        outputTokens: run.outputTokens + usage.outputTokens,
      });
      return Promise.resolve();
    },
    reapExpired: (now) =>
      Promise.resolve(
        [...runs.values()].filter(
          (run) =>
            run.status === "running" &&
            run.leaseExpiresAt !== null &&
            run.leaseExpiresAt.getTime() <= now.getTime(),
        ),
      ),
    reopenRun: (runId, now) => {
      const run = runs.get(runId);
      if (run === undefined || run.status !== "awaiting_approval") return Promise.resolve(null);
      const reopened: AgentRun = { ...run, status: "running", abortReason: null, updatedAt: now };
      runs.set(runId, reopened);
      return Promise.resolve(reopened);
    },
    isRunning: (runId) => Promise.resolve(runs.get(runId)?.status === "running"),
    createApproval: (input, now) => {
      const existing = [...approvals.values()].find(
        (approval) => approval.runId === input.runId && approval.toolCallId === input.toolCallId,
      );
      if (existing !== undefined) return Promise.resolve(existing);

      const approval: AgentApproval = {
        ...input,
        approval: input.approval,
        card: input.card,
        status: "pending",
        decidedByUserId: null,
        note: null,
        createdAt: now,
        decidedAt: null,
      };
      approvals.set(approval.id, approval);
      return Promise.resolve(approval);
    },
    getApproval: (id) => Promise.resolve(approvals.get(id) ?? null),
    approvalForCall: (runId, toolCallId) =>
      Promise.resolve(
        [...approvals.values()].find(
          (approval) => approval.runId === runId && approval.toolCallId === toolCallId,
        ) ?? null,
      ),
    revisionsIn: (conversationId) =>
      Promise.resolve(
        [...approvals.values()].filter(
          (approval) =>
            approval.conversationId === conversationId &&
            approval.status === "rejected" &&
            approval.note !== null,
        ).length,
      ),
    pendingApprovals: (conversationId, now) =>
      Promise.resolve(
        [...approvals.values()].filter(
          (approval) =>
            approval.conversationId === conversationId &&
            approval.status === "pending" &&
            approval.expiresAt.getTime() > now.getTime(),
        ),
      ),
    decideApproval: ({ id, runId, conversationId, status, decidedByUserId, note = null, now }) => {
      const approval = approvals.get(id);
      if (approval === undefined) return Promise.resolve({ state: "missing" as const });
      if (approval.runId !== runId || approval.conversationId !== conversationId) {
        return Promise.resolve({ state: "missing" as const });
      }
      if (approval.status !== "pending" || approval.expiresAt.getTime() <= now.getTime()) {
        return Promise.resolve({ state: "stale" as const, approval });
      }

      const decided: AgentApproval = {
        ...approval,
        status: status,
        decidedByUserId,
        note,
        decidedAt: now,
      };
      approvals.set(id, decided);
      return Promise.resolve({ state: "decided" as const, approval: decided });
    },
    findWorkspace: (id) =>
      Promise.resolve(
        id === "ws-1"
          ? {
              id: "ws-1",
              name: "Product brief",
              accountId: "account-1",
              docRoomId: "doc-1",
              archived: false,
            }
          : null,
      ),
    actorStillValid: () => Promise.resolve(membership),
    close: () => Promise.resolve(),
  };

  return {
    store,
    runs,
    approvals,
    addRun(run: AgentRun) {
      runs.set(run.id, run);
    },
    setMembership(value: boolean) {
      membership = value;
    },
  };
}

export function aRun(overrides: Partial<AgentRun> = {}): AgentRun {
  return {
    id: "run-1",
    conversationId: "conversation-1",
    messageId: "message-1",
    workspaceId: "ws-1",
    accountId: "account-1",
    requestedByUserId: "user-ada",
    status: "running",
    abortReason: null,
    leaseHolder: null,
    leaseExpiresAt: null,
    inputTokens: 0,
    outputTokens: 0,
    createdAt: new Date("2026-11-30T12:00:00.000Z"),
    updatedAt: new Date("2026-11-30T12:00:00.000Z"),
    ...overrides,
  };
}
