import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));

export type Manifest = {
  name: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

export type WorkspacePackage = {
  name: string;
  directory: string;
  manifest: Manifest;
};

export const SOURCE_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts"];

export const SQL_STATEMENT =
  /\b(create|alter|drop)\s+(table|schema|index|extension|sequence|view)\b/i;

const IMPORT_SPECIFIER =
  /(?:import|export)\s[^"']*?from\s+["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)/g;

const GENERATED_DIRECTORIES = new Set(["node_modules", ".next", "dist", "coverage"]);

export async function readText(path: string): Promise<string> {
  return readFile(path, "utf8");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringsOf(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;

  const entries = Object.entries(value).filter((entry): entry is [string, string] => {
    return typeof entry[1] === "string";
  });

  return Object.fromEntries(entries);
}

function manifestOf(value: unknown, path: string): Manifest {
  if (!isRecord(value) || typeof value.name !== "string") {
    throw new Error(`${path} needs a package name.`);
  }

  return {
    name: value.name,
    scripts: stringsOf(value.scripts),
    dependencies: stringsOf(value.dependencies),
    devDependencies: stringsOf(value.devDependencies),
  };
}

async function loadPackage(directory: string): Promise<WorkspacePackage> {
  const path = join(directory, "package.json");
  const manifest = manifestOf(JSON.parse(await readText(path)), path);
  return { name: manifest.name, directory, manifest };
}

export async function loadPackages(): Promise<WorkspacePackage[]> {
  const packages: WorkspacePackage[] = [];

  for (const group of ["packages", "apps"]) {
    const entries = await readdir(join(repoRoot, group), { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      packages.push(await loadPackage(join(repoRoot, group, entry.name)));
    }
  }

  return packages;
}

export async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (GENERATED_DIRECTORIES.has(entry.name)) continue;
      files.push(...(await listFiles(path)));
    } else {
      files.push(path);
    }
  }

  return files;
}

export function importsIn(source: string): string[] {
  const specifiers: string[] = [];
  for (const match of source.matchAll(IMPORT_SPECIFIER)) {
    const specifier = match[1] ?? match[2];
    if (specifier !== undefined) specifiers.push(specifier);
  }
  return specifiers;
}

export function matchesPackage(specifier: string, names: string[]): boolean {
  return names.some((name) => specifier === name || specifier.startsWith(`${name}/`));
}

export function declaredPackages(manifest: Manifest): string[] {
  return [
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.devDependencies ?? {}),
  ];
}
