import type { AgentRunStatus } from "@v2/contracts";
import { createUIMessageStream } from "ai";
import type { UIMessageChunk } from "ai";

import { streamAgentTurn } from "../agent/graph";
import { ModelBaseUrlMissingError, ModelKeyUnreadableError } from "../agent/model";
import type { ResolvedModel } from "../agent/model";
import { sanitizeErrorReason } from "../agent/model-usage";

import { type AgentService, REAP_GRACE_SECONDS } from "./context";
import { failureCopy } from "./failure-copy";
import { chatModelFor } from "./models";
import { nameThreadAfterTurn } from "./naming";
import { advance, closeRun } from "./runs";

export type TurnInput = {
  runId: string;
  text: string;
  retry: boolean;
};

export type TurnResult =
  | { kind: "missing-run" }
  | { kind: "not-running"; status: AgentRunStatus }
  | { kind: "model-failure"; code: string }
  | { kind: "no-model" }
  | { kind: "stream"; stream: ReadableStream<UIMessageChunk> };

export async function startTurn(service: AgentService, input: TurnInput): Promise<TurnResult> {
  const deps = service.dependencies();
  await deps.store.reapExpired(deps.now(), REAP_GRACE_SECONDS);

  const run = await deps.store.getRun(input.runId);
  if (run === null) return { kind: "missing-run" };

  if (run.status !== "running") return { kind: "not-running", status: run.status };

  let chatModel: ResolvedModel | null;
  try {
    chatModel = await chatModelFor(deps, run.organizationId);
  } catch (error) {
    if (error instanceof ModelKeyUnreadableError || error instanceof ModelBaseUrlMissingError) {
      await deps.store.finishRun({
        runId: run.id,
        status: "failed",
        reason: error.code,
        now: deps.now(),
      });
      return { kind: "model-failure", code: error.code };
    }

    throw error;
  }

  if (chatModel === null || deps.checkpointer === null) {
    await deps.store.finishRun({
      runId: run.id,
      status: "failed",
      reason: "model-not-configured",
      now: deps.now(),
    });
    return { kind: "no-model" };
  }

  const model = chatModel;
  const stream = createUIMessageStream({
    execute: async ({ writer }) => {
      try {
        const outcome = await advance(deps, run, model, async (graph) => {
          const turn = await streamAgentTurn(graph, input.text, { retry: input.retry });
          writer.merge(turn.stream);

          const settled = await turn.result;
          if (!settled.ok) throw settled.error;
          return settled.outcome;
        });
        await closeRun(deps, run, outcome);

        if (outcome.status === "failed") {
          writer.write({ type: "error", errorText: failureCopy(outcome.reason) });
        }

        void nameThreadAfterTurn(deps, run).catch(() => undefined);
      } catch (error) {
        const current = await deps.store.getRun(run.id);

        if (error instanceof Error && error.message === "busy") {
          writer.write({ type: "error", errorText: "This run is already being answered." });
          return;
        }

        if (current !== null && current.status !== "running") {
          return;
        }

        console.error("[agent] turn failed", sanitizeErrorReason(error, model.redactions));
        await closeRun(deps, run, { status: "failed", reason: "service-error" });
        writer.write({ type: "error", errorText: failureCopy("service-error") });
      }
    },
  });

  return { kind: "stream", stream };
}
