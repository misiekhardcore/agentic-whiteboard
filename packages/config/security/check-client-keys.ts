import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { loadEnvironment } from "../env/load";

import { findServerKeyLeaks } from "./client-keys";

/**
 * Fails a gate when a stack key would reach a browser.
 *
 * Source is checked before the build (client modules may not name a server-only
 * variable), and the root `build` runs this again over `.next/static` with the
 * real values from `.env`, so a key that leaked through some other path is
 * caught before it is served.
 *
 *   tsx packages/config/security/check-client-keys.ts [--root <dir>]
 */
const SOURCE_EXTENSIONS = [".ts", ".tsx", ".mts", ".js", ".jsx", ".mjs"];

type SourceFile = { path: string; text: string };

function workspaceRoot(start: string): string {
  let directory = resolve(start);

  while (true) {
    if (existsSync(join(directory, "pnpm-workspace.yaml"))) return directory;

    const parent = dirname(directory);
    if (parent === directory) throw new Error(`no pnpm-workspace.yaml above ${start}`);
    directory = parent;
  }
}

function filesUnder(directory: string, extensions: string[]): string[] {
  if (!existsSync(directory)) return [];

  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return filesUnder(path, extensions);

    return extensions.some((extension) => name.endsWith(extension)) ? [path] : [];
  });
}

function readAll(root: string, files: string[]): SourceFile[] {
  return files.map((path) => ({ path: relative(root, path), text: readFileSync(path, "utf8") }));
}

export function run(argv: string[] = process.argv): number {
  const rootArgument = argv.indexOf("--root");
  const root = workspaceRoot(rootArgument === -1 ? process.cwd() : (argv[rootArgument + 1] ?? ""));
  const app = join(root, "apps", "web");

  const modules = readAll(
    root,
    filesUnder(join(app, "app"), SOURCE_EXTENSIONS).concat(
      filesUnder(join(app, "src"), SOURCE_EXTENSIONS),
    ),
  );

  // The built client bundle only exists after `next build`, which is when the
  // second half of this check is worth running.
  const bundleDirectory = join(app, ".next", "static");
  const bundles = existsSync(bundleDirectory)
    ? readAll(root, filesUnder(bundleDirectory, [".js", ".mjs", ".css", ".html", ".json"]))
    : [];

  // The same layering the app uses, so a `.env.local` holding the real values is
  // checked instead of only `.env`.
  loadEnvironment(root);
  const env: Record<string, string | undefined> = process.env;
  const secrets = [
    env.SUPABASE_SECRET_KEY,
    env.SUPABASE_JWT_PRIVATE_KEY,
    env.BETTER_AUTH_SECRET,
    // Legacy values an old `.env` may still hold, so a stale secret that ships
    // is reported rather than silently ignored.
    env.SUPABASE_SERVICE_ROLE_KEY,
    env.JWT_SECRET,
  ].filter((secret): secret is string => typeof secret === "string" && secret.length > 0);

  const leaks = findServerKeyLeaks({ modules, bundles, secrets });

  if (leaks.length > 0) {
    console.error("[security] a server-only stack key would reach the browser:");
    for (const leak of leaks) console.error(`  - ${leak}`);
    console.error("Keep it in server code; the browser uses NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
    return 1;
  }

  console.log(
    `[security] no server key in ${modules.length} source files` +
      (bundles.length > 0 ? ` or ${bundles.length} client bundle files` : ""),
  );

  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = run();
}
