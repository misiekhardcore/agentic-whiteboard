import { agentCapabilities, invoke } from "@v2/capabilities";
import type { AppCapability, CapabilityContext, WorkspaceReader } from "@v2/capabilities";
import { unusedBilling, unusedOrganizations } from "@v2/capabilities/testing";
import type { AgentActor, RoomOwnerPort } from "@v2/contracts";

import type { AgentRunContext, ToolCall, ToolExecution, ToolPort, ToolSchema } from "./graph";

/** A capability the registry projects as a tool, narrowed to its projection. */
type ProjectedCapability = (typeof agentCapabilities)[number] & {
  tool: { kind: "tool"; name: string; description: string };
};

/** The capabilities the registry projects as tools, in registry order. */
export const projectedCapabilities = agentCapabilities.filter(
  (capability): capability is ProjectedCapability => capability.tool?.kind === "tool",
);

function actorFor(run: AgentRunContext): AgentActor {
  return {
    type: "agent",
    runId: run.runId,
    accountId: run.accountId,
    requestedByUserId: run.requestedByUserId,
  };
}

/**
 * The agent's tool catalog is the registry, not a second list. A tool's schema
 * is derived from the capability's own input, and its execution is `invoke`, so
 * the agent reaches the same kernel a person's click does.
 */
export function createAgentTools(ports: {
  workspaces: WorkspaceReader;
  rooms: RoomOwnerPort;
}): ToolPort {
  const contextFor = (run: AgentRunContext): CapabilityContext => ({
    actor: actorFor(run),
    workspaces: ports.workspaces,
    rooms: ports.rooms,
    organizations: unusedOrganizations,
    billing: unusedBilling,
  });

  return {
    schemas(): ToolSchema[] {
      return projectedCapabilities.map((capability) => ({
        name: capability.tool.name,
        description: capability.tool.description,
        parameters: capability.parameters ?? { type: "object" },
      }));
    },

    async execute(call: ToolCall, run: AgentRunContext): Promise<ToolExecution> {
      const capability = projectedCapabilities.find(
        (candidate) => candidate.tool.name === call.name,
      );

      if (capability === undefined) {
        return {
          ok: false,
          output: {
            ok: false,
            code: "not-found",
            error: `There is no tool called ${call.name}.`,
          },
        };
      }

      const result = await invoke(
        capability as AppCapability<unknown, Record<string, unknown>, unknown>,
        contextFor(run),
        call.input,
      );

      return { ok: result.ok, output: result };
    },
  };
}

/** A workspace reader over the run's own metadata store. */
export function agentWorkspaces(findById: WorkspaceReader["findById"]): WorkspaceReader {
  return {
    findById,
    listForAccount: () => Promise.reject(new Error("The agent does not list accounts.")),
    create: () => Promise.reject(new Error("The agent does not create workspaces in this slice.")),
  };
}
