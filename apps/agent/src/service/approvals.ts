import type { AgentRunStatus, ApprovalDecision } from "@v2/contracts";
import type { AgentRun } from "@v2/db";

import { pendingApprovals, resumeAgentTurn } from "../agent/graph";
import type { AgentOutcome } from "../agent/graph";
import type { PendingApproval } from "../agent/messages";
import { ModelBaseUrlMissingError, ModelKeyUnreadableError } from "../agent/model";
import type { ResolvedModel } from "../agent/model";
import { sanitizeErrorReason } from "../agent/model-usage";
import type { ToolCatalog } from "../agent/tools";

import type { AgentService, Resolved } from "./context";
import { contextOf } from "./context";
import { chatModelFor } from "./models";
import { advance, closeRun, graphFor } from "./runs";

const MEMBERSHIP_LOST = "You no longer have access to this workspace.";

export type ApprovalAnswerInput = {
  runId: string;
  toolCallId: string;
  decision: ApprovalDecision["decision"];
  note: string | null;
  decidedByUserId?: string;
};

export type ApprovalResult =
  | { kind: "missing-run" }
  | { kind: "not-owner" }
  | { kind: "not-awaiting"; status: AgentRunStatus }
  | { kind: "membership-lost" }
  | { kind: "model-failure"; code: string }
  | { kind: "no-model" }
  | { kind: "not-parked" }
  | { kind: "not-reopened"; status: AgentRunStatus }
  | { kind: "resume-failed" }
  | { kind: "answered"; status: AgentRunStatus };

export async function pendingView(
  deps: Resolved,
  run: AgentRun,
  call: {
    toolCallId: string;
    capability: string;
    args: Record<string, unknown>;
    description: string;
  },
): Promise<PendingApproval> {
  const view = (description: string, unavailableReason: string | null): PendingApproval => ({
    toolCallId: call.toolCallId,
    description,
    unavailableReason,
  });

  let prepared: Awaited<ReturnType<ToolCatalog["prepare"]>>;
  try {
    prepared = await deps.catalog.prepare(
      { id: call.toolCallId, name: call.capability, args: call.args },
      contextOf(run),
    );
  } catch (error) {
    const reason =
      error instanceof Error ? error.message : "This change cannot be prepared right now.";
    return view(reason, reason);
  }

  if (prepared.kind === "refused") {
    const output = prepared.result.output as { error?: unknown };
    const reason =
      typeof output.error === "string" ? output.error : "This change cannot be prepared right now.";
    return view(reason, reason);
  }

  const member = await deps.store.actorStillValid(run.memberId);
  if (!member) {
    return view(prepared.prepared.description, MEMBERSHIP_LOST);
  }

  const eligibility = await deps.catalog.availability({
    prepared: prepared.prepared,
    approverUserId: run.requestedByUserId,
    run: contextOf(run),
  });

  return view(prepared.prepared.description, eligibility.available ? null : eligibility.reason);
}

export async function answerApproval(
  service: AgentService,
  input: ApprovalAnswerInput,
): Promise<ApprovalResult> {
  const deps = service.dependencies();
  const run = await deps.store.getRun(input.runId);
  if (run === null) return { kind: "missing-run" };

  const decidedByUserId =
    input.decidedByUserId !== undefined && input.decidedByUserId.length > 0
      ? input.decidedByUserId
      : run.requestedByUserId;

  if (run.requestedByUserId !== decidedByUserId) return { kind: "not-owner" };

  if (run.status !== "awaiting_approval") return { kind: "not-awaiting", status: run.status };

  const member = await deps.store.actorStillValid(run.memberId);
  if (!member) return { kind: "membership-lost" };

  let chatModel: ResolvedModel | null;
  try {
    chatModel = await chatModelFor(deps, run.organizationId);
  } catch (error) {
    if (error instanceof ModelKeyUnreadableError || error instanceof ModelBaseUrlMissingError) {
      return { kind: "model-failure", code: error.code };
    }

    throw error;
  }

  if (chatModel === null || deps.checkpointer === null) return { kind: "no-model" };

  const parked = await pendingApprovals(graphFor(deps, run, chatModel.model));
  const target = parked.find((call) => call.toolCallId === input.toolCallId);

  if (target === undefined) return { kind: "not-parked" };

  const now = deps.now();
  const reopened = await deps.store.reopenRun(run.id, now).catch(() => null);
  if (reopened === null) return { kind: "not-reopened", status: run.status };

  const answer = {
    toolCallId: target.toolCallId,
    decision: input.decision,
    note: input.note,
  };
  let outcome: AgentOutcome;
  try {
    outcome = await advance(deps, reopened, chatModel, (graph) => resumeAgentTurn(graph, answer));
  } catch (error) {
    console.error(
      "[agent] approval resume failed",
      sanitizeErrorReason(error, chatModel.redactions),
    );
    await closeRun(deps, reopened, { status: "failed", reason: "service-error" });
    return { kind: "resume-failed" };
  }

  await closeRun(deps, reopened, outcome);
  return { kind: "answered", status: outcome.status };
}
