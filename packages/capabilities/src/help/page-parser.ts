export const HELP_PAGE_SLUGS = [
  "getting-started",
  "workspaces-and-kanban",
  "documents-and-rooms",
  "canvases-and-rooms",
  "the-agent",
  "plans-and-billing",
  "organizations-members-roles",
  "credits",
  "failures",
  "keyboard-shortcuts",
  "security",
] as const;

export type HelpPageSlug = (typeof HELP_PAGE_SLUGS)[number];

export type HelpPage = {
  slug: string;
  title: string;
  summary: string;
  tags: string[];
  body: string;
};

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

function field(lines: readonly string[], name: string): string | undefined {
  const prefix = `${name}:`;
  const line = lines.find((candidate) => candidate.trimStart().startsWith(prefix));
  return line?.slice(line.indexOf(prefix) + prefix.length).trim();
}

function unquote(value: string): string {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1).trim();
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).trim();
  }
  return value;
}

function tagsOf(raw: string | undefined): string[] {
  if (raw === undefined) return [];
  const inner = raw.startsWith("[") && raw.endsWith("]") ? raw.slice(1, -1).trim() : raw.trim();
  if (inner.length === 0) return [];
  return inner
    .split(",")
    .map((tag) => unquote(tag.trim()))
    .filter((tag) => tag.length > 0);
}

export function parseHelpPage(slug: string, source: string): HelpPage {
  const match = FRONTMATTER.exec(source);
  if (match === null) {
    throw new Error(`The help page ${slug} starts with no frontmatter.`);
  }

  const lines = (match[1] ?? "").split(/\r?\n/);
  const title = unquote(field(lines, "title") ?? "");
  const summary = unquote(field(lines, "summary") ?? "");
  const tags = tagsOf(field(lines, "tags"));

  if (title.length === 0 || summary.length === 0 || tags.length === 0) {
    throw new Error(`The help page ${slug} needs title, summary and tags in its frontmatter.`);
  }

  const body = source.slice(match[0].length).replace(/^\r?\n/, "");

  return { slug, title, summary, tags, body };
}

export function headingAnchor(heading: string): string {
  return heading
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
