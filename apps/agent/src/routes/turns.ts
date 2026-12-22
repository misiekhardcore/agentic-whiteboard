import { createUIMessageStreamResponse } from "ai";
import { Hono } from "hono";
import { z } from "zod";

import type { AgentService } from "../service/context";
import { failureCopy } from "../service/failure-copy";
import { startTurn } from "../service/turns";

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
    const result = await startTurn(service, {
      runId: body.runId,
      text: body.text,
      retry: body.retry === true,
    });

    if (result.kind === "missing-run") {
      return c.json({ error: "That run could not be found." }, 404, NO_STORE);
    }

    if (result.kind === "not-running") {
      return c.json({ status: result.status }, 409, NO_STORE);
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

    return createUIMessageStreamResponse({ stream: result.stream });
  });
}
