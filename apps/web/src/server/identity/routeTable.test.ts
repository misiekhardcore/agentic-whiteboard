import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The one authorization gate, asserted instead of remembered. A route handler
 * or a Server Action that reads data without `requireActor()` is how a second,
 * weaker auth path appears; this walks the real app directory so adding one
 * fails here.
 */
const APP = join(import.meta.dirname, "../../../app");

/**
 * Modules that authenticate themselves and therefore do not take an actor from
 * a session. Keep this list explicit: a new entry is a review decision, not a
 * convenience.
 */
const SELF_AUTHENTICATED = [
  // better-auth's own endpoints: sign-in, sign-up, reset, invite acceptance,
  // OAuth callbacks and sign-out. They run before a session exists.
  "api/auth/[...all]/route.ts",
  // Sign-in, sign-up, reset and provider sign-in: the pre-auth flows.
  "(auth)/actions.ts",
  // Signing out deletes whatever session the request carries. There is no
  // actor to require, and a signed-out visitor has nothing to lose.
  "(app)/actions.ts",
  // The billing provider's webhook. It has no session: Stripe signs the
  // payload, and the adapter refuses anything whose signature does not match.
  "api/billing/webhook/route.ts",
];

/** Every module that answers a request: a route handler or a Server Action. */
function guardedFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return guardedFiles(path);
    return entry === "route.ts" || entry === "actions.ts" ? [path] : [];
  });
}

/**
 * A mention of `requireActor` is not a call to it: a comment that names the
 * gate must not satisfy the gate. Comments are stripped first, then the call is
 * required.
 */
function callsRequireActor(source: string): boolean {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

  return /\brequireActor\s*\(/.test(code);
}

describe("the route table", () => {
  it("resolves every handler's actor through requireActor", () => {
    const files = guardedFiles(APP);

    expect(files.length).toBeGreaterThan(0);

    const offenders = files
      .map((file) => relative(APP, file))
      .filter((file) => !SELF_AUTHENTICATED.includes(file))
      .filter((file) => !callsRequireActor(readFileSync(join(APP, file), "utf8")));

    expect(offenders).toEqual([]);
  });
});
