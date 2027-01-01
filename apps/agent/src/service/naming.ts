import type { AgentRun } from "@v2/db";

import type { ResolvedModel } from "../agent/model";
import { sanitizeErrorReason } from "../agent/model-usage";
import { isFirstTurn, nameThread } from "../agent/title";

import type { Resolved } from "./context";
import { modelCallbacks, titleModelFor } from "./models";
import { threadMessages } from "./runs";

export async function nameThreadAfterTurn(deps: Resolved, run: AgentRun): Promise<void> {
  if (deps.threads === null || deps.checkpointer === null) return;

  let resolvedTitle: ResolvedModel | null;
  try {
    resolvedTitle = await titleModelFor(deps, run.organizationId);
  } catch (error) {
    console.error("[ai] titles", sanitizeErrorReason(error));
    return;
  }

  if (resolvedTitle === null) return;

  const messages = await threadMessages(deps, run.conversationId);
  if (!isFirstTurn(messages)) return;

  await nameThread({
    threadId: run.conversationId,
    messages,
    model: resolvedTitle.model,
    threads: deps.threads,
    ...modelCallbacks(deps, run, resolvedTitle, "title"),
  });
}
