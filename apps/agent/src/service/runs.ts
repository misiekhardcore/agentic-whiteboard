import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { BaseMessage } from "@langchain/core/messages";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import type { AgentRun } from "@v2/db";

import { readCheckpoint } from "../agent/graph";
import type { AgentGraphDependencies, AgentOutcome, AuthorityCheck, Usage } from "../agent/graph";
import type { ResolvedModel } from "../agent/model";

import { contextOf, type Resolved } from "./context";
import { modelCallbacks } from "./models";

export function authorityFor(deps: Resolved, runId: string): AuthorityCheck {
  return {
    check: async () => {
      const current = await deps.store.getRun(runId);
      if (current === null) return { ok: false, status: "aborted", reason: "run-missing" };
      if (current.status !== "running") {
        return { ok: false, status: "stopped", reason: "stopped-by-person" };
      }

      const valid = await deps.store.actorStillValid(current.memberId);

      return valid ? { ok: true } : { ok: false, status: "aborted", reason: "membership-removed" };
    },
  };
}

export function graphFor(
  deps: Resolved,
  run: AgentRun,
  model: BaseChatModel,
): AgentGraphDependencies {
  if (deps.checkpointer === null) {
    throw new Error("The agent graph needs a checkpointer.");
  }

  return {
    model,
    catalog: deps.catalog,
    authority: authorityFor(deps, run.id),
    checkpointer: deps.checkpointer,
    run: contextOf(run),
  };
}

export function graphForThread(
  deps: Resolved,
  conversationId: string,
  workspaceId: string | null = null,
): AgentGraphDependencies {
  return {
    model: deps.model as BaseChatModel,
    catalog: deps.catalog,
    authority: { check: () => Promise.resolve({ ok: true }) },
    checkpointer: deps.checkpointer as BaseCheckpointSaver,
    run: {
      runId: "",
      conversationId,
      messageId: "",
      workspaceId,
      organizationId: "",
      memberId: "",
      userId: "",
    },
  };
}

export async function threadMessages(deps: Resolved, threadId: string): Promise<BaseMessage[]> {
  return readCheckpoint(graphForThread(deps, threadId));
}

export async function advance<T>(
  deps: Resolved,
  run: AgentRun,
  resolvedModel: ResolvedModel,
  step: (graph: AgentGraphDependencies) => Promise<T>,
): Promise<T> {
  if (deps.checkpointer === null) {
    throw new Error("The agent graph needs a checkpointer.");
  }

  const holder = `agent-${process.pid}-${deps.newId()}`;
  const claimed = await deps.store.claimLease({
    runId: run.id,
    holder,
    now: deps.now(),
    ttlSeconds: deps.leaseSeconds,
  });

  if (!claimed) throw new Error("busy");

  const controller = new AbortController();
  const heartbeat = setInterval(() => {
    void (async () => {
      const alive = await deps.store.heartbeat({
        runId: run.id,
        holder,
        now: deps.now(),
        ttlSeconds: deps.leaseSeconds,
      });
      if (!alive) controller.abort();
    })().catch(() => undefined);
  }, deps.heartbeatIntervalMs);
  heartbeat.unref();

  try {
    return await step({
      model: resolvedModel.model,
      catalog: deps.catalog,
      authority: authorityFor(deps, run.id),
      checkpointer: deps.checkpointer,
      run: contextOf(run),
      now: deps.now,
      ...modelCallbacks(deps, run, resolvedModel, "chat"),
      onUsage: (usage: Usage) => {
        void deps.store.addUsage(run.id, usage, deps.now()).catch(() => undefined);
      },
      signal: controller.signal,
    });
  } finally {
    clearInterval(heartbeat);
    await deps.store.releaseLease(run.id, holder).catch(() => undefined);
  }
}

export async function closeRun(
  deps: Resolved,
  run: AgentRun,
  outcome: AgentOutcome,
): Promise<void> {
  await deps.store.finishRun({
    runId: run.id,
    status: outcome.status,
    reason: outcome.reason ?? null,
    now: deps.now(),
  });
}
