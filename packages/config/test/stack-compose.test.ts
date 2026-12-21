import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { stackEnvironment, stackSecrets } from "../stack/env";

const repositoryRoot = fileURLToPath(new URL("../../../", import.meta.url));

function composeFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    if (["node_modules", ".git", ".next", ".worktrees"].includes(name)) return [];

    const path = join(directory, name);
    if (statSync(path).isDirectory()) return composeFiles(path);

    return /^(docker-)?compose.*\.ya?ml$/.test(name) ? [relative(repositoryRoot, path)] : [];
  });
}

function volumesOf(compose: string): string[] {
  const lines = compose.split("\n");
  const start = lines.findIndex((line) => line === "volumes:");
  if (start === -1) return [];

  return lines
    .slice(start + 1)
    .filter((line) => /^ {2}[a-z][a-z0-9-]*:\s*$/.test(line))
    .map((line) => line.trim().replace(":", ""));
}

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
const productionStackCompose = readFileSync(
  join(repositoryRoot, "supabase", "docker-compose.prod.yml"),
  "utf8",
);

describe("the repository's compose files", () => {
  it("carries the stack and the app's file, so only the stack file starts a database", () => {
    expect(composeFiles(repositoryRoot).sort()).toEqual([
      "compose.yml",
      "supabase/docker-compose.prod.yml",
      "supabase/docker-compose.yml",
    ]);
    const appCompose = readFileSync(join(repositoryRoot, "compose.yml"), "utf8");
    expect(appCompose).not.toMatch(
      /^\s+image:\s*(?:postgres|redis|minio|supabase\/postgres|supabase\/minio)/m,
    );
  });

  it("starts every service the ticket names from that one file", () => {
    expect(servicesOf(stackCompose).sort()).toEqual(
      [
        "api-gw",
        "db",
        "imgproxy",
        "mail",
        "meta",
        "minio",
        "minio-createbucket",
        "redis",
        "rest",
        "realtime",
        "storage",
        "studio",
      ].sort(),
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

  it("keeps the gateway off the public interfaces and reaches it through the proxy network", () => {
    expect(stackCompose).toContain("127.0.0.1:${API_GW_HTTP_PORT:-8000}:8000/tcp");
    expect(productionStackCompose).toMatch(
      /api-gw:[\s\S]*proxy:[\s\S]*aliases:[\s\S]*- supabase-gateway/,
    );
    expect(productionStackCompose).toMatch(/networks:[\s\S]*proxy:[\s\S]*external: true/);
  });

  it("wires only the new key generation, in compose and in the gateway", () => {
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
  });

  it("verifies only the EC key, and proves the old generation is refused", () => {
    const smoke = readFileSync(join(repositoryRoot, "scripts", "stack-smoke.ts"), "utf8");
    const stackEnv = readFileSync(join(repositoryRoot, "scripts", "stack-env.ts"), "utf8");

    expect(smoke).toContain("signEs256");
    expect(smoke).toMatch(/legacy/i);
    expect(stackEnv).toContain("REALTIME_MANAGEMENT_TOKEN");
  });

  it("turns public channel access off on every db:up, where the seed cannot undo it", () => {
    const dbUp = readFileSync(join(repositoryRoot, "scripts/db-up.ts"), "utf8");
    const stackEnv = readFileSync(join(repositoryRoot, "scripts/stack-env.ts"), "utf8");

    expect(dbUp).toContain("enforcePrivateChannels");
    expect(stackEnv).toMatch(/private_only:\s*true/);
  });

  it("keeps the objects in MinIO through the s3 backend, off the service's own disk", () => {
    expect(stackCompose).toMatch(/^ {6}STORAGE_BACKEND: s3$/m);
    expect(stackCompose).toMatch(/^ {6}GLOBAL_S3_ENDPOINT: http:\/\/minio:9000$/m);
    expect(stackCompose).toMatch(/^ {6}GLOBAL_S3_BUCKET: \$\{GLOBAL_S3_BUCKET\}$/m);
    expect(volumesOf(stackCompose)).toContain("minio-data");
  });

  it("keeps the cluster in a named volume, so `down -v` really drops it", () => {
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

  it("uploads each unit job's coverage from the folder its package lives in", () => {
    const unit = workflow.slice(
      workflow.indexOf("\n  unit:"),
      workflow.indexOf("\n  integration:"),
    );
    const entries = [...unit.matchAll(/^ {10}- package: ([\w-]+)\n {12}directory: (\S+)$/gm)].map(
      (match) => ({ packageName: match[1] ?? "", directory: match[2] ?? "" }),
    );

    expect(entries.length).toBeGreaterThan(0);
    expect(
      entries
        .filter(({ directory }) => directory === "apps")
        .map(({ packageName }) => packageName)
        .sort(),
    ).toEqual(["agent", "collab", "web"]);
    for (const { packageName, directory } of entries) {
      expect(existsSync(join(repositoryRoot, directory, packageName, "package.json"))).toBe(true);
    }
    expect(unit).toContain("${{ matrix.directory }}/${{ matrix.package }}/coverage/lcov.info");
  });

  it("keeps the stack keys out of the full stack job environment, so compose reads them from supabase/.env", () => {
    const stackKeys = new Set(
      stackEnvironment({
        database: "agentic_whiteboard_v2",
        password: "postgres",
        exposedPort: "54322",
        redisPort: "63790",
        gatewayPort: "8000",
        secrets: stackSecrets(),
      }).map(([name]) => name),
    );
    const jobBlocks: string[] = [];
    let current: string[] = [];

    for (const line of workflow.slice(workflow.indexOf("jobs:")).split("\n").slice(1)) {
      if (/^ {2}[a-z][a-z0-9-]*:\s*$/.test(line)) {
        if (current.length > 0) jobBlocks.push(current.join("\n"));
        current = [line];
      } else if (current.length > 0) {
        current.push(line);
      }
    }
    if (current.length > 0) jobBlocks.push(current.join("\n"));

    const fullStackJobs = jobBlocks.filter((block) => /run: pnpm db:up\s*$/m.test(block));

    expect(fullStackJobs.length).toBeGreaterThan(0);
    for (const block of fullStackJobs) {
      const assigned = [...block.matchAll(/^\s+([A-Z][A-Z0-9_]+):/gm)].map(
        (match) => match[1] ?? "",
      );

      expect(assigned.filter((name) => stackKeys.has(name))).toEqual([]);
    }
  });
});

describe("the one connection string", () => {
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
