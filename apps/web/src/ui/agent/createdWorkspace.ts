import type { UIMessage } from "ai";

export type CreatedWorkspace = { id: string; name: string };

function workspaceOf(output: unknown): CreatedWorkspace | null {
  if (typeof output !== "object" || output === null) return null;

  const workspace = (output as { workspace?: unknown }).workspace;
  if (typeof workspace !== "object" || workspace === null) return null;

  const { id, name } = workspace as { id?: unknown; name?: unknown };
  return typeof id === "string" && typeof name === "string" ? { id, name } : null;
}

export function createdWorkspacesOf(messages: readonly UIMessage[]): CreatedWorkspace[] {
  const found = new Map<string, CreatedWorkspace>();

  for (const message of messages) {
    for (const part of message.parts) {
      const candidate = part as {
        type: string;
        toolName?: string;
        state?: string;
        output?: unknown;
      };

      const toolName =
        candidate.toolName ??
        (candidate.type.startsWith("tool-") ? candidate.type.slice("tool-".length) : undefined);

      if (toolName !== "workspace.createFromPlan") continue;
      if (candidate.state !== "output-available") continue;

      const workspace = workspaceOf(candidate.output);
      if (workspace !== null) found.set(workspace.id, workspace);
    }
  }

  return [...found.values()];
}

export function workspacesToEnter(
  messages: readonly UIMessage[],
  known: ReadonlySet<string>,
): CreatedWorkspace[] {
  return createdWorkspacesOf(messages).filter((workspace) => !known.has(workspace.id));
}
