import { zValidator as honoZValidator } from "@hono/zod-validator";
import type { ValidationTargets } from "hono";
import type { ZodType } from "zod";

const NO_STORE = { "cache-control": "no-store" } as const;

export function zValidator<Schema extends ZodType, Target extends keyof ValidationTargets>(
  target: Target,
  schema: Schema,
  fallbackMessage = "The request is invalid.",
) {
  return honoZValidator(target, schema, (result, c) => {
    if (result.success) return undefined;
    return c.json({ error: result.error.issues[0]?.message ?? fallbackMessage }, 400, NO_STORE);
  });
}
