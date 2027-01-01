import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const webRoot = fileURLToPath(new URL("../../..", import.meta.url));

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    if (entry === "node_modules" || entry === ".next" || entry === "e2e") return [];

    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    if (!/\.(ts|tsx)$/.test(entry) || entry.endsWith(".test.ts") || entry.endsWith(".test.tsx")) {
      return [];
    }

    return [path];
  });
}

function filesMatching(pattern: RegExp): string[] {
  return sourceFiles(webRoot)
    .filter((path) => pattern.test(readFileSync(path, "utf8")))
    .map((path) => relative(webRoot, path).replaceAll("\\", "/"));
}

describe("one chat panel on every surface", () => {
  it("keeps the conversation hook in one place", () => {
    expect(filesMatching(/\buseChat\(/)).toEqual(["src/ui/chat/chat-session.tsx"]);
  });

  it("keeps the composer in one component", () => {
    expect(filesMatching(/PromptInput/)).toEqual(["src/ui/chat/ChatPanel.tsx"]);
  });

  it("uses the UI library queue instead of a local list", () => {
    const panel = readFileSync(join(webRoot, "src/ui/chat/ChatPanel.tsx"), "utf8");

    expect(panel).toContain('from "@konopskidev/ui/components/ai/prompt-queue"');
    expect(panel).toContain("<PromptQueue");
    expect(panel).toContain("Queued prompts · {count}");
    expect(panel).toContain('queue: "Queue prompt"');
    expect(panel).toContain("hint={hint}");
    expect(panel).not.toContain("{hint}</p>");
    expect(filesMatching(/QueuedPromptList/)).toEqual([]);
  });

  it("mounts the conversation state above the routes, so navigation keeps it", () => {
    const providers = readFileSync(join(webRoot, "app/providers.tsx"), "utf8");
    const layout = readFileSync(join(webRoot, "app/(app)/layout.tsx"), "utf8");

    expect(providers).not.toContain("ChatSessionProvider");
    expect(layout).toContain("<ChatSessionProvider");
    expect(layout).toContain("<AppShell");
  });

  it("scopes the conversation state to the active organization", () => {
    const layout = readFileSync(join(webRoot, "app/(app)/layout.tsx"), "utf8");

    expect(layout).toContain("key={session.actor.organizationId}");
    expect(layout).toContain("organizationId={session.actor.organizationId}");
  });

  it("stops the server run and its credits when the active stream ends", () => {
    const session = readFileSync(join(webRoot, "src/ui/chat/chat-session.tsx"), "utf8");

    expect(session).toContain('headers.get("x-agent-run-id")');
    expect(session).toContain("stopAgentRun");
  });
});
