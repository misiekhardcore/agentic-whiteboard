import { createUIMessageStream, createUIMessageStreamResponse } from "ai";
import { Hono } from "hono";
import { z } from "zod";

import { streamAgentTurn } from "../agent/graph";
import type { ResolvedModel } from "../agent/model";
import { sanitizeErrorReason } from "../agent/model-usage";
import { REAP_GRACE_SECONDS } from "../service/context";
import type { AgentService } from "../service/context";
import { failureCopy } from "../service/failure-copy";
import { MODEL_NOT_CONFIGURED, chatModelFor, modelFailureCode } from "../service/models";
import { nameThreadAfterTurn } from "../service/naming";
import { advance, closeRun } from "../service/runs";

import { NO_STORE } from "./respond";
import { zValidator } from "./validation";

const INVALID = "A turn needs a run id and its message text.";
const LENGTH = "The message must be between 1 and 32000 characters.";

const turnBody = z.object(
  {
    runId: z.string({ error: INVALID }),
    text: z
      .string({ error: INVALID })
      .refine((value) => value.trim().length > 0 && value.length <= 32_000, { error: LENGTH })
      .transform((value) => value.trim()),
    retry: z.boolean().optional(),
  },
  { error: INVALID },
);

export function turnsApp(service: AgentService) {
  return new Hono({ strict: true }).post("/", zValidator("json", turnBody, INVALID), async (c) => {
    const body = c.req.valid("json");
    const deps = service.dependencies();
    await deps.store.reapExpired(deps.now(), REAP_GRACE_SECONDS);

    const run = await deps.store.getRun(body.runId);
    if (run === null) return c.json({ error: "That run could not be found." }, 404, NO_STORE);

    if (run.status !== "running") return c.json({ status: run.status }, 409, NO_STORE);

    let chatModel: ResolvedModel | null;
    try {
      chatModel = await chatModelFor(deps, run.organizationId);
    } catch (error) {
      const code = modelFailureCode(error);
      if (code === null) throw error;

      await deps.store.finishRun({
        runId: run.id,
        status: "failed",
        reason: code,
        now: deps.now(),
      });
      return c.json({ error: failureCopy(code) }, 503, NO_STORE);
    }

    if (chatModel === null || deps.checkpointer === null) {
      await deps.store.finishRun({
        runId: run.id,
        status: "failed",
        reason: "model-not-configured",
        now: deps.now(),
      });
      return c.json({ error: MODEL_NOT_CONFIGURED }, 503, NO_STORE);
    }

    const model = chatModel;
    const retry = body.retry === true;
    const stream = createUIMessageStream({
      execute: async ({ writer }) => {
        try {
          const outcome = await advance(deps, run, model, async (graph) => {
            const turn = await streamAgentTurn(graph, body.text, { retry });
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

    return createUIMessageStreamResponse({ stream });
  });
}
