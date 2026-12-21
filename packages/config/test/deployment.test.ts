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

describe("the application image", () => {
  it("builds one multi-stage Node 22 image and runs it as a non-root user", () => {
    const dockerfile = read("Dockerfile");

    expect(dockerfile).toMatch(/^FROM node:22/m);
    expect((dockerfile.match(/^FROM /gm) ?? []).length).toBeGreaterThanOrEqual(3);
    const user = /^USER\s+(\S+)\s*$/m.exec(dockerfile)?.[1];

    expect(user).toBeDefined();
    expect(user).not.toBe("root");
    expect(user).not.toBe("0");
  });

  it("ships the web standalone build and the agent, collab and migrate bundles", () => {
    const dockerfile = read("Dockerfile");

    expect(dockerfile).toContain(".next/standalone");
    expect(dockerfile).toContain("apps/agent/dist/index.js");
    expect(dockerfile).toContain("apps/collab/dist/index.js");
    expect(dockerfile).toContain("packages/db/dist/migrate.js");
    expect(dockerfile).toContain("packages/db/drizzle");
  });

  it("never copies a secret or takes one as a build argument", () => {
    const dockerfile = read("Dockerfile");
    const declarations = dockerfile
      .split("\n")
      .filter((line) => /^\s*(?:ARG|ENV)\s+/.test(line))
      .join("\n");

    expect(declarations).not.toMatch(
      /(SECRET|PASSWORD|PRIVATE_KEY|DATABASE_URL|SUPABASE_SECRET_KEY|BETTER_AUTH)/,
    );
    expect(dockerfile).not.toContain("COPY .env");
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

  it("runs the prebuilt image with the commit tag and never builds on the server", () => {
    for (const name of ["agent", "collab", "migrate", "web"]) {
      const block = serviceBlock(compose, name);
      expect(block, name).toContain("image: agentic-whiteboard:${TAG");
      expect(block, name).toContain("pull_policy: never");
      expect(block, name).toMatch(/^ {4}mem_limit: \S+/m);
      expect(block, name).toContain("env_file:");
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
});

describe("the deploy script", () => {
  const path = join(repositoryRoot, "scripts/deploy.sh");
  const script = read("scripts/deploy.sh");

  it("is executable and builds the image on the laptop", () => {
    expect(existsSync(path)).toBe(true);
    expect(statSync(path).mode & 0o111).not.toBe(0);
    expect(script).toContain("docker build");
    expect(script).toContain("rev-parse --short");
  });

  it("streams the image and syncs the compose file and env to the server", () => {
    expect(script).toMatch(/docker save/);
    expect(script).toMatch(/gzip/);
    expect(script).toMatch(/ssh/);
    expect(script).toMatch(/docker load/);
    expect(script).toContain("/opt/agentic-whiteboard");
    expect(script).toContain("compose.yml");
    expect(script).toContain(".env");
    expect(script).toContain("chmod 600");
  });

  it("starts the stack, smoke-tests the public HTTPS URL and rolls back on failure", () => {
    expect(script).toMatch(/compose .*up -d --wait/);
    expect(script).toContain("curl -fsS");
    expect(script).toContain("https://");
    expect(script.toLowerCase()).toContain("rollback");
    expect(script).toContain("TAG=");
  });

  it("never runs git or builds on the server", () => {
    expect(script).not.toMatch(/ssh[^\n]*git /);
    expect(script).not.toMatch(/ssh[^\n]*docker build/);
    expect(script).not.toMatch(/ssh[^\n]*pnpm build/);
  });
});

describe("the server Caddy site", () => {
  const caddyfile = read("deploy/Caddyfile");

  it("serves the app hostname over HTTP behind the Cloudflare tunnel", () => {
    expect(caddyfile).toContain("http://{$APP_HOSTNAME}");
    expect(caddyfile).not.toContain("auto_https on");
  });

  it("routes documents and canvases to collab, agent to agent and the rest to web", () => {
    expect(caddyfile).toMatch(/handle_path \/doc\/\*[\s\S]*?reverse_proxy collab:3003/);
    expect(caddyfile).toMatch(/handle_path \/canvas\/\*[\s\S]*?reverse_proxy collab:3004/);
    expect(caddyfile).toMatch(/handle_path \/agent\/\*[\s\S]*?reverse_proxy agent:3002/);
    expect(caddyfile).toMatch(/handle \{[\s\S]*?reverse_proxy web:3000/);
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
  });
});
