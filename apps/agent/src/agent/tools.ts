import { agentCapabilities, invoke } from "@v2/capabilities";
import type { AppCapability, CapabilityContext, WorkspaceReader } from "@v2/capabilities";
import { unusedBilling, unusedOrganizations } from "@v2/capabilities/testing";
import type { AgentActor, RoomOwnerPort } from "@v2/contracts";

import type { AgentRunContext, ToolCall, ToolExecution, ToolPort, ToolSchema } from "./graph";

/** The capabilities the registry projects as tools, in registry order. */
export const projectedCapabilities = agentCapabilities.filter(
  (capability) => capability.tool.kind === "tool",
);

function toolNameOf(capability: (typeof projectedCapabilities)[number]): string | null {
  return capability.tool.kind === "tool" ? capability.tool.name : null;
}

function descriptionOf(capability: (typeof projectedCapabilities)[number]): string {
  return capability.tool.kind === "tool" ? capability.tool.description : capability.description;
}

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
      return projectedCapabilities.flatMap((capability) => {
        const name = toolNameOf(capability);
        if (name === null) return [];

        return [
          {
            name,
            description: descriptionOf(capability),
            parameters: capability.parameters ?? { type: "object" },
          },
        ];
      });
    },

    async execute(call: ToolCall, run: AgentRunContext): Promise<ToolExecution> {
      const capability = projectedCapabilities.find(
        (candidate) => toolNameOf(candidate) === call.name,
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
