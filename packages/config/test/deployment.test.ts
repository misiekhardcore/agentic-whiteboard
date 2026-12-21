import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const repositoryRoot = fileURLToPath(new URL("../../../", import.meta.url));

function read(path: string): string {
  return readFileSync(join(repositoryRoot, path), "utf8");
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

function serviceBlock(compose: string, name: string): string {
  const lines = compose.split("\n");
  const start = lines.findIndex((line) => line === `  ${name}:`);
  if (start === -1) return "";

  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {2}[a-z][a-z0-9-]*:\s*$/.test(line));

  return [lines[start], ...(end === -1 ? rest : rest.slice(0, end))].join("\n");
}

const serviceImages = [
  {
    name: "web",
    dockerfile: "apps/web/Dockerfile",
    build: "pnpm --filter @v2/web build",
    copies: [".next/standalone", "apps/web/public"],
  },
  {
    name: "agent",
    dockerfile: "apps/agent/Dockerfile",
    build: "pnpm --filter @v2/agent build",
    copies: ["apps/agent/dist/index.js", "apps/agent/dist/help-cli.js", "docs/help"],
  },
  {
    name: "collab",
    dockerfile: "apps/collab/Dockerfile",
    build: "pnpm --filter @v2/collab build",
    copies: ["apps/collab/dist/index.js"],
  },
  {
    name: "migrate",
    dockerfile: "packages/db/Dockerfile",
    build: "pnpm --filter @v2/db build",
    copies: ["packages/db/dist/migrate.js", "packages/db/drizzle"],
  },
] as const;

describe("the service images", () => {
  it("has one Dockerfile per service and no shared application image", () => {
    expect(existsSync(join(repositoryRoot, "Dockerfile"))).toBe(false);
    for (const image of serviceImages) {
      expect(existsSync(join(repositoryRoot, image.dockerfile)), image.dockerfile).toBe(true);
    }
  });

  it("builds each image on Node 22 and runs it as a non-root user", () => {
    for (const image of serviceImages) {
      const dockerfile = read(image.dockerfile);

      expect(dockerfile, image.name).toMatch(/^FROM node:22/m);
      expect((dockerfile.match(/^FROM /gm) ?? []).length, image.name).toBeGreaterThanOrEqual(3);
      const user = /^USER\s+(\S+)\s*$/m.exec(dockerfile)?.[1];

      expect(user, image.name).toBeDefined();
      expect(user, image.name).not.toBe("root");
      expect(user, image.name).not.toBe("0");
    }
  });

  it("builds only its own service and ships only its runtime files", () => {
    for (const image of serviceImages) {
      const dockerfile = read(image.dockerfile);

      expect(dockerfile, image.name).toContain(image.build);
      for (const copy of image.copies) {
        expect(dockerfile, `${image.name}: ${copy}`).toContain(copy);
      }
    }
  });

  it("never copies a secret or takes one as a build argument", () => {
    for (const image of serviceImages) {
      const dockerfile = read(image.dockerfile);
      const declarations = dockerfile
        .split("\n")
        .filter((line) => /^\s*(?:ARG|ENV)\s+/.test(line))
        .join("\n");

      expect(declarations, image.name).not.toMatch(
        /(SECRET|PASSWORD|PRIVATE_KEY|DATABASE_URL|SUPABASE_SECRET_KEY|BETTER_AUTH)/,
      );
      expect(dockerfile, image.name).not.toContain("COPY .env");
    }
  });

  it("leaves secrets, local env files, dependencies and build output out of the context", () => {
    const dockerignore = read(".dockerignore");

    for (const entry of [
      ".git",
      "node_modules",
      ".next",
      "dist",
      "coverage",
      ".worktrees",
      ".env",
      ".env.*",
      "supabase/.env",
      "supabase/.env.*",
      "*.tsbuildinfo",
    ]) {
      expect(dockerignore, entry).toMatch(
        new RegExp(`^${entry.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|\\/|\\*)`, "m"),
      );
    }
  });
});

describe("the application compose file", () => {
  const compose = read("compose.yml");

  it("starts web, agent, collab and the one-shot migrate service", () => {
    expect(servicesOf(compose).sort()).toEqual(["agent", "collab", "migrate", "web"]);
  });

  it("runs one prebuilt image per service with the commit tag and never builds on the server", () => {
    expect(compose).not.toMatch(/^\s+build:/m);
    for (const { name } of serviceImages) {
      const block = serviceBlock(compose, name);
      expect(block, name).toContain(`image: agentic-whiteboard-${name}:\${TAG}`);
      expect(block, name).toContain("pull_policy: never");
      expect(block, name).toMatch(/^ {4}mem_limit: \S+/m);
      expect(block, name).toContain("env_file:");
      expect(block, name).not.toContain("command:");
    }
  });

  it("publishes no port and starts the app services only after migrations finish", () => {
    expect(compose).not.toMatch(/^\s+ports:/m);
    for (const name of ["agent", "collab", "web"]) {
      expect(serviceBlock(compose, name), name).toMatch(
        /depends_on:[\s\S]*migrate:\s*\n\s+condition: service_completed_successfully/,
      );
    }
  });

  it("keeps one collab replica with a minute to flush before it stops", () => {
    const collab = serviceBlock(compose, "collab");

    expect(collab).toMatch(/replicas:\s*1\b/);
    expect(collab).toContain("stop_grace_period: 60s");
  });

  it("joins the external proxy network with stable aliases Caddy can route to", () => {
    expect(compose).toMatch(/networks:\s*\n\s+proxy:\s*\n\s+external: true/);
    for (const name of ["web", "agent", "collab"]) {
      const block = serviceBlock(compose, name);
      expect(block, name).toMatch(
        new RegExp(`proxy:\\s*\\n\\s+aliases:\\s*\\[${name}\\]|aliases:\\s*\\n\\s+- ${name}`),
      );
    }
  });

  it("reaches the separate Supabase project over an external shared network", () => {
    expect(compose).toMatch(/supabase:\s*\n\s+external: true\s*\n\s+name: supabase_default/);
    for (const name of ["agent", "collab", "migrate", "web"]) {
      expect(serviceBlock(compose, name), name).toContain("supabase");
    }
  });

  it("keeps collab's SQLite canvas rooms in a named volume at CANVAS_SYNC_DATA_DIR", () => {
    const collab = serviceBlock(compose, "collab");

    expect(compose).toMatch(/^ {2}canvas-data:\s*$/m);
    expect(collab).toMatch(/canvas-data:\/app\/data\/canvas/);
    expect(collab).toContain("CANVAS_SYNC_DATA_DIR: /app/data/canvas");
  });

  it("gives every long-running service a healthcheck", () => {
    for (const name of ["agent", "collab", "web"]) {
      expect(serviceBlock(compose, name), name).toContain("healthcheck:");
    }
  });

  it("sends the service secret on the agent healthcheck", () => {
    const agent = serviceBlock(compose, "agent");

    expect(agent).toMatch(/healthcheck:[\s\S]*AGENT_SERVICE_SECRET/);
    expect(agent).toMatch(/healthcheck:[\s\S]*authorization/);
  });
});

describe("the deploy script", () => {
  const path = join(repositoryRoot, "scripts/deploy.sh");
  const script = read("scripts/deploy.sh");

  it("is executable and builds every image on the laptop", () => {
    expect(existsSync(path)).toBe(true);
    expect(statSync(path).mode & 0o111).not.toBe(0);
    expect(script).toContain("docker build");
    expect(script).toContain("rev-parse --short");
    for (const image of serviceImages) {
      expect(script, image.name).toContain(image.dockerfile);
    }
    expect(script).toContain("NEXT_PUBLIC_SITE_URL");
  });

  it("streams every image and syncs the compose file and env to the server", () => {
    expect(script).toMatch(/docker save/);
    expect(script).toMatch(/gzip/);
    expect(script).toMatch(/ssh/);
    expect(script).toMatch(/docker load/);
    expect(script).toContain("/opt/agentic-whiteboard");
    expect(script).toContain("compose.yml");
    expect(script).toContain(".env");
    expect(script).toContain("chmod 600");
  });

  it("syncs and starts the separate Supabase stack, applies the policies and creates the bucket", () => {
    expect(script).toContain("supabase/docker-compose.yml");
    expect(script).toContain("supabase/docker-compose.prod.yml");
    expect(script).toContain("supabase/.env.production");
    expect(script).toMatch(
      /compose -f docker-compose\.yml -f docker-compose\.prod\.yml up -d --wait/,
    );
    expect(script).toContain("supabase/utils/app-db-grants.sql");
    expect(script).toContain("supabase/utils/better-auth-rls.sql");
    expect(script).toContain("supabase/utils/realtime-rls.sql");
    expect(script).toContain("/storage/v1/bucket");
    expect(script).not.toMatch(
      /compose -f docker-compose\.yml -f docker-compose\.prod\.yml up -d --wait[^\n]*\bmail\b/,
    );
  });

  it("generates fresh production env values and keeps the files out of git", () => {
    expect(existsSync(join(repositoryRoot, "scripts/production-env.ts"))).toBe(true);
    expect(read(".gitignore")).toMatch(/^\.env\.\*$/m);
    expect(read("supabase/.gitignore")).toContain(".env.production");
  });

  it("keeps production billing in Stripe test mode and preserves the webhook secret", () => {
    const generator = read("scripts/production-env.ts");

    expect(generator).toContain("STRIPE_WEBHOOK_SECRET");
    expect(generator).toContain("sk_test_");
    expect(generator).toContain("pk_test_");
    expect(read("docs/architecture/billing-and-plans.md")).toMatch(/Stripe test mode/i);
  });

  it("starts the stack, smoke-tests the public HTTPS URL and rolls back on failure", () => {
    expect(script).toMatch(/compose .*up -d --wait/);
    expect(script).toContain("curl -fsS");
    expect(script).toContain("https://");
    expect(script.toLowerCase()).toContain("rollback");
    expect(script).toContain("TAG=");
  });

  it("never runs git, builds or syncs a Caddyfile on the server", () => {
    expect(script).not.toMatch(/ssh[^\n]*git /);
    expect(script).not.toMatch(/ssh[^\n]*docker build/);
    expect(script).not.toMatch(/ssh[^\n]*pnpm build/);
    expect(script).not.toContain("Caddyfile");
  });

  it("tags every image latest and transfers both tags", () => {
    expect(script).toContain('LATEST_TAG="latest"');
    expect(script).toMatch(/--tag "\$repository:\$LATEST_TAG"/);
    expect(script).toMatch(/docker save "\$repository:\$TAG" "\$repository:\$LATEST_TAG"/);
  });

  it("dumps the production database before the new stack starts", () => {
    const backupIndex = script.indexOf("\tbackup_database\n");
    const startIndex = script.indexOf("\tstart_stack\n");

    expect(backupIndex).toBeGreaterThan(-1);
    expect(startIndex).toBeGreaterThan(backupIndex);
    expect(script).toContain("pg_dump");
    expect(script).toContain("pre-");
    expect(script).toContain("gzip -t");
  });

  it("installs the backup, restore and helper scripts on the server", () => {
    expect(script).toContain("scripts/backup.sh");
    expect(script).toContain("scripts/restore.sh");
    expect(script).toContain("scripts/lib.sh");
    expect(script).toContain("backups");
  });

  it("keeps the newest releases and backups and removes the rest", () => {
    expect(script).toContain("DEPLOY_KEEP_RELEASES");
    expect(script).toContain("cleanup_releases");
    expect(script).toMatch(/grep -Ev '\^\(<none>\|latest\)\$'/);
    expect(script).toMatch(/docker image rm/);
    expect(script).toMatch(/rm -f -- "\$old_backup"/);
    expect(script).toContain("docker builder prune");
  });
});

describe("the backup scripts", () => {
  it("ships nightly backup, restore, shared helpers and documentation", () => {
    for (const path of [
      "scripts/backup.sh",
      "scripts/restore.sh",
      "scripts/lib.sh",
      "docs/backup-and-restore.md",
    ]) {
      expect(existsSync(join(repositoryRoot, path)), path).toBe(true);
    }
    expect(statSync(join(repositoryRoot, "scripts/backup.sh")).mode & 0o111).not.toBe(0);
    expect(statSync(join(repositoryRoot, "scripts/restore.sh")).mode & 0o111).not.toBe(0);
  });

  it("dumps the Supabase database, mirrors the media bucket and keeps 14 dumps", () => {
    const backup = read("scripts/backup.sh");

    expect(backup).toContain("pg_dump");
    expect(backup).toContain("mc mirror");
    expect(backup).toContain("DEFAULT_KEEP=14");
    expect(backup).toContain("/opt/backups/agentic-whiteboard");
    expect(backup).toContain("docker-compose.prod.yml");
    expect(backup).toContain("--docker-compose");
    expect(backup).toContain("gzip -t");
  });

  it("restores a dump in one transaction and requires --force over existing tables", () => {
    const restore = read("scripts/restore.sh");

    expect(restore).toContain("--single-transaction");
    expect(restore).toContain("--force");
    expect(restore).toContain("psql");
    expect(restore).toContain("docker-compose.prod.yml");
  });
});

describe("the server Caddy configuration", () => {
  it("is not stored in the repository", () => {
    expect(existsSync(join(repositoryRoot, "deploy/Caddyfile"))).toBe(false);
  });
});

describe("the web build output", () => {
  it("uses Next standalone output traced from the workspace root", () => {
    const config = read("apps/web/next.config.ts");

    expect(config).toMatch(/output:\s*["']standalone["']/);
    expect(config).toMatch(/outputFileTracingRoot/);
  });

  it("bundles the agent service so the image can run it without node_modules", () => {
    const agent = JSON.parse(read("apps/agent/package.json")) as {
      scripts: Record<string, string>;
    };

    expect(agent.scripts.build).toContain("createRequire");
    expect(agent.scripts.build).toContain("src/help/cli-main.ts");
    expect(agent.scripts.build).toContain("dist/help-cli.js");
  });
});
