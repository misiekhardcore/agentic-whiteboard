export type ChatSurfaceContext = {
  workspaceId: string;
  workspaceName: string | null;
};

export const EXAMPLE_PROMPTS = [
  "Plan a product launch from scratch",
  "Summarise what I am working on",
  "Draft a project brief",
] as const;

export function composerContextSentence(context: ChatSurfaceContext | null): string {
  if (context === null) return "The agent will act on no workspace until you name one.";

  if (context.workspaceName === null) return "The agent will act on this workspace.";

  return `The agent will act on “${context.workspaceName}”.`;
}

export function emptyChatSentence(context: ChatSurfaceContext | null): string {
  if (context === null) {
    return "Describe the work you want to start, and the agent will take it from there.";
  }

  if (context.workspaceName === null) {
    return "Ask the agent about this workspace, and it will read the document or change the canvas.";
  }

  return `Ask the agent about “${context.workspaceName}”, and it will read the document or change the canvas.`;
}

export function runWorkspaceIdOf(context: ChatSurfaceContext | null): string | null {
  return context?.workspaceId ?? null;
}

export function turnBodyFor(
  threadId: string,
  context: ChatSurfaceContext | null,
): { threadId: string; workspaceId?: string } {
  const workspaceId = runWorkspaceIdOf(context);

  return workspaceId === null ? { threadId } : { threadId, workspaceId };
}
