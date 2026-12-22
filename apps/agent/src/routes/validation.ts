import { zValidator as honoZValidator } from "@hono/zod-validator";
import type { ZodType } from "zod";

import { NO_STORE } from "./respond";

export function zValidator<T extends ZodType>(target: "json", schema: T, fallbackMessage: string) {
  return honoZValidator(target, schema, (result, c) => {
    if (result.success) return undefined;
    return c.json({ error: result.error.issues[0]?.message ?? fallbackMessage }, 400, NO_STORE);
  });
}
