import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { HELP_PAGE_SLUGS, parseHelpPage } from "@v2/capabilities";
import type { HelpPage } from "@v2/capabilities";

function helpDirectory(): string {
  let current = process.cwd();
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = join(current, "docs", "help");
    if (existsSync(candidate)) return candidate;
    const parent = resolve(current, "..");
    if (parent === current) break;
    current = parent;
  }
  throw new Error("Could not find docs/help from the working directory.");
}

export async function readHelpPages(directory: string = helpDirectory()): Promise<HelpPage[]> {
  const pages: HelpPage[] = [];
  for (const slug of HELP_PAGE_SLUGS) {
    const source = await readFile(join(directory, `${slug}.md`), "utf8");
    pages.push(parseHelpPage(slug, source));
  }

  return pages;
}

export async function readHelpPage(
  slug: string,
  directory: string = helpDirectory(),
): Promise<HelpPage | null> {
  if (!(HELP_PAGE_SLUGS as readonly string[]).includes(slug)) return null;
  const source = await readFile(join(directory, `${slug}.md`), "utf8");
  return parseHelpPage(slug, source);
}
