import { APPROVAL_DECISIONS } from "@v2/contracts";
import { Hono } from "hono";
import { z } from "zod";

import { answerApproval } from "../service/approvals";
import type { AgentService } from "../service/context";
import { failureCopy } from "../service/failure-copy";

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
      const result = await answerApproval(service, {
        runId: body.runId,
        toolCallId: body.toolCallId,
        decision: body.decision,
        note: body.note ?? null,
        ...(body.decidedByUserId === undefined ? {} : { decidedByUserId: body.decidedByUserId }),
      });

      if (result.kind === "missing-run") {
        return c.json({ error: "That approval's run could not be found." }, 404, NO_STORE);
      }

      if (result.kind === "not-owner") {
        return c.json(
          { error: "Only the person this card was shown to can answer it." },
          403,
          NO_STORE,
        );
      }

      if (result.kind === "not-awaiting") {
        return c.json({ status: result.status }, 409, NO_STORE);
      }

      if (result.kind === "membership-lost") {
        return c.json(
          { error: "You no longer have access to this run, so the change was not applied." },
          403,
          NO_STORE,
        );
      }

      if (result.kind === "model-failure") {
        return c.json({ error: failureCopy(result.code) }, 503, NO_STORE);
      }

      if (result.kind === "no-model") {
        return c.json(
          { error: "The agent's model is not configured for this deployment." },
          503,
          NO_STORE,
        );
      }

      if (result.kind === "not-parked") {
        return c.json({ status: "not-parked" }, 409, NO_STORE);
      }

      if (result.kind === "not-reopened") {
        return c.json({ status: result.status }, 409, NO_STORE);
      }

      if (result.kind === "resume-failed") {
        return c.json({ error: "The approval could not be resumed." }, 500, NO_STORE);
      }

      return c.json({ status: result.status }, 200, NO_STORE);
    },
  );
}
