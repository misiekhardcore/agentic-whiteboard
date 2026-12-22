import type { MiddlewareHandler } from "hono";

import { authorizeServiceRequest } from "../service-secret";

const NO_STORE = { "cache-control": "no-store" } as const;

export function serviceAuth({ secret }: { secret: string | (() => string) }): MiddlewareHandler {
  return async (c, next) => {
    const value = typeof secret === "function" ? secret() : secret;

    if (
      !authorizeServiceRequest({
        authorization: c.req.header("authorization") ?? null,
        secret: value,
      })
    ) {
      return c.json({ error: "Unauthorized." }, 401, NO_STORE);
    }

    await next();
  };
}
