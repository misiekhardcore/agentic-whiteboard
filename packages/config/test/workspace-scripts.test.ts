import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const repositoryRoot = join(import.meta.dirname, "../../..");

type Manifest = {
  name: string;
  scripts: Record<string, string>;
  directory?: string;
};

function specFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    if (["node_modules", ".next", "dist", "coverage", "e2e"].includes(name)) return [];
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return specFiles(path);
    return path.endsWith(".spec.ts") ? [path] : [];
  });
}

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
      .map((path) => ({
        ...manifest(path),
        directory: join(path, ".."),
      })),
  );
}

const root = manifest(join(repositoryRoot, "package.json"));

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

describe("the test layers", () => {
  it("gives every package a unit suite and a test script that runs it", () => {
    for (const pkg of workspacePackages()) {
      expect(Object.keys(pkg.scripts), pkg.name).toContain("test:unit");
      expect(Object.keys(pkg.scripts), pkg.name).toContain("test");
      expect(pkg.scripts.test, pkg.name).toContain("test:unit");
    }
  });

  it("gives an integration suite to exactly the packages with a spec file", () => {
    for (const pkg of workspacePackages()) {
      const specs = specFiles(pkg.directory as string);
      const hasIntegration = Object.keys(pkg.scripts).includes("test:int");

      expect(hasIntegration, `${pkg.name} declares test:int`).toBe(specs.length > 0);
      if (specs.length === 0) continue;

      expect(pkg.scripts["test:unit"], pkg.name).not.toContain(".spec.ts");
      expect(pkg.scripts["test:int"], pkg.name).toContain("vitest.int.config.mts");
      expect(pkg.scripts.test, pkg.name).toContain("test:int");
    }
  });

  it("runs the layers separately from the root", () => {
    expect(root.scripts.test).toBe("pnpm -r test");
    expect(root.scripts["test:unit"]).toBe("pnpm -r test:unit");
    expect(root.scripts["test:int"]).toBe("pnpm -r --if-present test:int");
  });

  it("keeps verify at the layers that need no service", () => {
    expect(root.scripts.verify).toBe(
      "pnpm format:check && pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build",
    );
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
