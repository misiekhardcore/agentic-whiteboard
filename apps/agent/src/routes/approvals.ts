import { APPROVAL_DECISIONS } from "@v2/contracts";
import { Hono } from "hono";
import { z } from "zod";

import { pendingApprovals, resumeAgentTurn } from "../agent/graph";
import type { AgentOutcome } from "../agent/graph";
import type { ResolvedModel } from "../agent/model";
import { sanitizeErrorReason } from "../agent/model-usage";
import type { AgentService } from "../service/context";
import { failureCopy } from "../service/failure-copy";
import { MODEL_NOT_CONFIGURED, chatModelFor, modelFailureCode } from "../service/models";
import { advance, closeRun, graphFor } from "../service/runs";

import { NO_STORE } from "./respond";
import { zValidator } from "./validation";

const INVALID =
  "An answer needs the run and call it answers, and a decision — approve, reject or revise, with a note to revise.";

const approvalBody = z
  .object(
    {
      runId: z.string({ error: INVALID }),
      toolCallId: z.string({ error: INVALID }),
      decision: z.enum(APPROVAL_DECISIONS, { error: INVALID }),
      note: z.string({ error: INVALID }).optional(),
      decidedByUserId: z.string({ error: INVALID }).optional(),
    },
    { error: INVALID },
  )
  .refine((value) => value.decision !== "revise" || (value.note ?? "").trim().length > 0, {
    error: INVALID,
  });

export function approvalsApp(service: AgentService) {
  return new Hono({ strict: true }).post(
    "/decision",
    zValidator("json", approvalBody, INVALID),
    async (c) => {
      const body = c.req.valid("json");
      const deps = service.dependencies();
      const run = await deps.store.getRun(body.runId);
      if (run === null) {
        return c.json({ error: "That approval's run could not be found." }, 404, NO_STORE);
      }

      const decidedByUserId =
        body.decidedByUserId !== undefined && body.decidedByUserId.length > 0
          ? body.decidedByUserId
          : run.requestedByUserId;

      if (run.requestedByUserId !== decidedByUserId) {
        return c.json(
          { error: "Only the person this card was shown to can answer it." },
          403,
          NO_STORE,
        );
      }

      if (run.status !== "awaiting_approval") {
        return c.json({ status: run.status }, 409, NO_STORE);
      }

      const member = await deps.store.actorStillValid(run.memberId);
      if (!member) {
        return c.json(
          { error: "You no longer have access to this run, so the change was not applied." },
          403,
          NO_STORE,
        );
      }

      let chatModel: ResolvedModel | null;
      try {
        chatModel = await chatModelFor(deps, run.organizationId);
      } catch (error) {
        const code = modelFailureCode(error);
        if (code === null) throw error;
        return c.json({ error: failureCopy(code) }, 503, NO_STORE);
      }

      if (chatModel === null || deps.checkpointer === null) {
        return c.json({ error: MODEL_NOT_CONFIGURED }, 503, NO_STORE);
      }

      const parked = await pendingApprovals(graphFor(deps, run, chatModel.model));
      const target = parked.find((call) => call.toolCallId === body.toolCallId);
      if (target === undefined) return c.json({ status: "not-parked" }, 409, NO_STORE);

      const reopened = await deps.store.reopenRun(run.id, deps.now()).catch(() => null);
      if (reopened === null) return c.json({ status: run.status }, 409, NO_STORE);

      const answer = {
        toolCallId: target.toolCallId,
        decision: body.decision,
        note: body.note ?? null,
      };
      let outcome: AgentOutcome;
      try {
        outcome = await advance(deps, reopened, chatModel, (graph) =>
          resumeAgentTurn(graph, answer),
        );
      } catch (error) {
        console.error(
          "[agent] approval resume failed",
          sanitizeErrorReason(error, chatModel.redactions),
        );
        await closeRun(deps, reopened, { status: "failed", reason: "service-error" });
        return c.json({ error: "The approval could not be resumed." }, 500, NO_STORE);
      }

      await closeRun(deps, reopened, outcome);
      return c.json({ status: outcome.status }, 200, NO_STORE);
    },
  );
}
