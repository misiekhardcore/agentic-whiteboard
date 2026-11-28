import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const repositoryRoot = fileURLToPath(new URL("../../../", import.meta.url));

/** Every compose file in the tree, ignoring dependencies and Git internals. */
function composeFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    if (name === "node_modules" || name === ".git" || name === ".next") return [];

    const path = join(directory, name);
    if (statSync(path).isDirectory()) return composeFiles(path);

    return /^(docker-)?compose.*\.ya?ml$/.test(name) ? [relative(repositoryRoot, path)] : [];
  });
}

/**
 * The named volumes a compose file declares: the two-space children of its
 * top-level `volumes:` block.
 */
function volumesOf(compose: string): string[] {
  const lines = compose.split("\n");
  const start = lines.findIndex((line) => line === "volumes:");
  if (start === -1) return [];

  return lines
    .slice(start + 1)
    .filter((line) => /^ {2}[a-z][a-z0-9-]*:\s*$/.test(line))
    .map((line) => line.trim().replace(":", ""));
}

/**
 * The service names of a compose file: the two-space-indented keys under
 * `services:`, up to the next top-level key (the `volumes:` block also has
 * two-space children).
 */
function servicesOf(compose: string): string[] {
  const lines = compose.split("\n");
  const start = lines.findIndex((line) => line === "services:");
  const body = lines.slice(start + 1);
  const end = body.findIndex((line) => line.length > 0 && !line.startsWith(" "));

  return (end === -1 ? body : body.slice(0, end))
    .filter((line) => /^ {2}[a-z][a-z0-9-]*:\s*$/.test(line))
    .map((line) => line.trim().replace(":", ""));
}

const stackCompose = readFileSync(join(repositoryRoot, "supabase", "docker-compose.yml"), "utf8");

describe("the repository's compose files", () => {
  it("is the stack's file and nothing else, so no other file starts a database", () => {
    expect(composeFiles(repositoryRoot)).toEqual(["supabase/docker-compose.yml"]);
  });

  it("starts every service the ticket names from that one file", () => {
    expect(servicesOf(stackCompose).sort()).toEqual(
      ["api-gw", "db", "imgproxy", "mail", "meta", "rest", "realtime", "storage", "studio"].sort(),
    );
  });

  it("carries the stack minus the canvas service, which is v2's own room owner", () => {
    expect(stackCompose).not.toMatch(/^\s+canvas:/m);
    expect(stackCompose).not.toMatch(/canvas-rooms/);
  });

  it("runs one database, on the port the app's connection string names", () => {
    expect(stackCompose.match(/^ {4}image: supabase\/postgres:/gm)).toHaveLength(1);
    expect(stackCompose).toContain("127.0.0.1:${POSTGRES_EXPOSED_PORT:-54322}:5432/tcp");
  });

  it("carries no client-facing legacy key, in compose or in the gateway", () => {
    // A complete replacement means the names are gone, not merely unused: an
    // empty `${ANON_KEY}` still reaches the RBAC principals as `exact: ''`,
    // where a request without an apikey header would match the admin policy on
    // /pg/ and /rest/v1/.
    const template = readFileSync(
      join(repositoryRoot, "supabase", "volumes", "api", "envoy", "lds.template.yaml"),
      "utf8",
    );

    for (const source of [stackCompose, template]) {
      expect(source).not.toMatch(/\$\{ANON_KEY\}/);
      expect(source).not.toMatch(/\$\{SERVICE_ROLE_KEY\}/);
      expect(source).not.toMatch(/\$\{JWT_SECRET\}/);
    }

    expect(template).not.toMatch(/local (ANON_KEY|SERVICE_ROLE_KEY) =/);

    // Storage still calls its own inputs ANON_KEY / SERVICE_KEY, but the values
    // are the ES256 pair; what must not come back is a placeholder for a legacy
    // value in the file an operator copies.
    const example = readFileSync(join(repositoryRoot, ".env.example"), "utf8");
    for (const name of [
      "JWT_SECRET",
      "SUPABASE_SERVICE_ROLE_KEY",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    ]) {
      expect(example).not.toMatch(new RegExp(`^${name}=`, "m"));
    }
  });

  it("verifies only the EC key, and proves the old generation is refused", () => {
    const smoke = readFileSync(join(repositoryRoot, "scripts", "stack-smoke.ts"), "utf8");
    const stackEnv = readFileSync(join(repositoryRoot, "scripts", "stack-env.ts"), "utf8");

    expect(smoke).toContain("signEs256");
    expect(smoke).toMatch(/legacy/i);
    // Realtime's management API and health check still take HS256, so the token
    // they use is derived from the internal secret, never from a client key.
    expect(stackEnv).toContain("REALTIME_MANAGEMENT_TOKEN");
  });

  it("turns public channel access off on every db:up, where the seed cannot undo it", () => {
    // Private channels only hold while the tenant setting is off: with it on,
    // Realtime skips the `realtime.messages` policy and accepts any public join.
    // It is tenant configuration rather than SQL - the self-host seed writes the
    // permissive default on every boot - so `db:up` (and therefore `db:reset`)
    // sets it through Realtime's API.
    const dbUp = readFileSync(join(repositoryRoot, "scripts/db-up.ts"), "utf8");
    const stackEnv = readFileSync(join(repositoryRoot, "scripts/stack-env.ts"), "utf8");

    expect(dbUp).toContain("enforcePrivateChannels");
    expect(stackEnv).toMatch(/private_only:\s*true/);
  });

  it("keeps the cluster in a named volume, so `down -v` really drops it", () => {
    // A host path (`./volumes/db/data`) survives `docker compose down -v`, which
    // only removes named volumes: the database then outlives the command that
    // promises to drop it, and the next `db:up` starts on yesterday's cluster -
    // its `jwks` row still encrypted with the secret that generated it.
    const source = /^\s+-\s+([^:\s]+):\/var\/lib\/postgresql\/data/m.exec(stackCompose)?.[1];

    expect(source).toBeDefined();
    expect(source).not.toMatch(/^[./]/);
    expect(volumesOf(stackCompose)).toContain(source);
  });
});

describe("the commands the README and CI promise", () => {
  const rootPackage = JSON.parse(readFileSync(join(repositoryRoot, "package.json"), "utf8")) as {
    scripts: Record<string, string>;
  };
  const workflow = readFileSync(join(repositoryRoot, ".github/workflows/ci.yml"), "utf8");

  // The issue names the first three; the rest are the stack's table in the
  // README. A missing one is a CI step that fails in under a second.
  const promised = ["db:up", "db:down", "db:setup", "db:reset", "db:policies", "stack:check"];

  it.each(promised)("package.json defines %s", (name) => {
    expect(Object.keys(rootPackage.scripts)).toContain(name);
  });

  it("the CI workflow only calls scripts the root package defines", () => {
    const called = [...workflow.matchAll(/pnpm (?!-)([\w.:-]+)/g)]
      .map((match) => match[1] ?? "")
      .filter((name) => name.includes(":"));

    expect(called.length).toBeGreaterThan(0);
    for (const name of called) expect(Object.keys(rootPackage.scripts)).toContain(name);
  });
});

describe("the one connection string", () => {
  // Every place a default exists must name the stack's database on its port:
  // a second default pointing anywhere else would be a second database.
  const files = [
    ".env.example",
    "apps/web/playwright.config.ts",
    "apps/web/e2e/support.ts",
    "apps/web/src/server/database.ts",
    "packages/db/drizzle.config.ts",
  ];

  it.each(files)("%s points at agentic_whiteboard_v2 on 54322", (path) => {
    expect(readFileSync(join(repositoryRoot, path), "utf8")).toMatch(
      /54322\/agentic_whiteboard_v2/,
    );
  });
});
