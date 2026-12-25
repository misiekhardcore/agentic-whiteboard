import type { Env, MiddlewareHandler } from "hono";

type BodyInput<Target extends "json" | "form", Body> = {
  in: { [Key in Target]: Body };
  out: { [Key in Target]: Body };
};

export function jsonBody<Body>(): MiddlewareHandler<Env, string, BodyInput<"json", Body>> {
  return async (_c, next) => {
    await next();
  };
}

export function formBody<Body>(): MiddlewareHandler<Env, string, BodyInput<"form", Body>> {
  return async (_c, next) => {
    await next();
  };
}
