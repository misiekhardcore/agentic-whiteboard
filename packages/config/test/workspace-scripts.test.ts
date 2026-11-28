import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * One command surface: every task a person or CI runs starts at the repository
 * root, and every package defines the tasks the root aggregates. `cd apps/web`
 * before running something is the habit this keeps away.
 */
const repositoryRoot = join(import.meta.dirname, "../../..");

type Manifest = { name: string; scripts: Record<string, string> };

function manifest(path: string): Manifest {
  return JSON.parse(readFileSync(path, "utf8")) as Manifest;
}

function workspacePackages(): Manifest[] {
  return ["apps", "packages"].flatMap((group) =>
    readdirSync(join(repositoryRoot, group), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(repositoryRoot, group, entry.name, "package.json"))
      .filter((path) => {
        try {
          readFileSync(path);
          return true;
        } catch {
          return false;
        }
      })
      .map(manifest),
  );
}

const root = manifest(join(repositoryRoot, "package.json"));

/** The tasks every package runs the same way; the root aggregates them. */
const standard = ["lint", "typecheck", "test"];

describe("the root command surface", () => {
  it("runs the standard tasks across every package", () => {
    for (const task of [...standard, "format", "format:check", "build", "dev"]) {
      expect(Object.keys(root.scripts)).toContain(task);
    }
  });

  it.each(workspacePackages().map((pkg) => [pkg.name, pkg] as const))(
    "%s defines the tasks the root aggregates",
    (_name, pkg) => {
      for (const task of standard) expect(Object.keys(pkg.scripts)).toContain(task);
    },
  );

  it("reaches a single app or package without changing directory", () => {
    // `pnpm dev:web`, `pnpm test:collab`, `pnpm build:agent`: the root names
    // the target, so no one has to remember `--filter` or a path.
    const targets = new Map(
      workspacePackages().map((pkg) => [pkg.name.replace("@v2/", ""), pkg] as const),
    );

    for (const [target, pkg] of targets) {
      for (const task of ["dev", "build", "test", "start"]) {
        const script = root.scripts[`${task}:${target}`];
        const exists = Object.keys(pkg.scripts).includes(task);

        if (exists) {
          expect(script, `${task}:${target} is missing from the root`).toBeDefined();
          expect(script).toContain(`@v2/${target}`);
          expect(script).toContain(task);
        } else {
          expect(
            script,
            `${task}:${target} exists without a ${task} in ${pkg.name}`,
          ).toBeUndefined();
        }
      }
    }
  });

  it("gives every proxied script a package task to run", () => {
    for (const [name, command] of Object.entries(root.scripts)) {
      const match = /^pnpm --filter @v2\/([a-z-]+) ([\w:-]+)$/.exec(command);
      if (!match) continue;

      const [, target = "", task = ""] = match;
      const pkg = workspacePackages().find((candidate) => candidate.name === `@v2/${target}`);

      expect(pkg, `${name} names a package that does not exist`).toBeDefined();
      expect(Object.keys(pkg?.scripts ?? {}), `${name} runs a task ${target} lacks`).toContain(
        task,
      );
    }
  });
});

describe("the documented commands", () => {
  const guide = readFileSync(join(repositoryRoot, "AGENTS.md"), "utf8");
  const documented = [...guide.matchAll(/^pnpm ([\w:.-]+)/gm)].map((match) => match[1] ?? "");

  it("are all real root scripts", () => {
    expect(documented.length).toBeGreaterThan(0);
    for (const name of documented) expect(Object.keys(root.scripts)).toContain(name);
  });
});
