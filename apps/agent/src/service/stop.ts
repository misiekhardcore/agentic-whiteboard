import type { AgentRunStatus } from "@v2/contracts";

import type { AgentService } from "./context";

export type StopResult =
  { kind: "missing" } | { kind: "stopped" } | { kind: "status"; status: AgentRunStatus };

export async function stopRun(service: AgentService, runId: string): Promise<StopResult> {
  const deps = service.dependencies();
  const run = await deps.store.getRun(runId);

  if (run === null) return { kind: "missing" };

  if (run.status === "running") {
    await deps.store.finishRun({
      runId: run.id,
      status: "stopped",
      reason: "stopped-by-person",
      now: deps.now(),
    });
    return { kind: "stopped" };
  }

  return { kind: "status", status: run.status };
}
