import { agentCapabilities, invoke, modelInputOf } from "@v2/capabilities";
import type { AppCapability, CapabilityContext, WorkspaceReader } from "@v2/capabilities";
import { unusedBilling, unusedOrganizations } from "@v2/capabilities/testing";
import type { AgentActor, Result, RoomOwnerPort } from "@v2/contracts";
import type { z } from "zod";

export type AgentRunContext = {
  runId: string;
  conversationId: string;
  messageId: string;
  workspaceId: string | null;
  accountId: string;
  requestedByUserId: string;
};

export type ToolCall = { id: string; name: string; args: unknown };

export type ToolDefinition = {
  name: string;
  description: string;
  schema: z.ZodType;
};

export type ToolResult = { ok: boolean; output: unknown };

/** Tools are executed through the capability kernel, never directly. */
export type ToolCatalog = {
  definitions(): ToolDefinition[];
  execute(call: ToolCall, run: AgentRunContext): Promise<ToolResult>;
};

/** A capability the registry projects as a tool, narrowed to its projection. */
type ProjectedCapability = (typeof agentCapabilities)[number] & {
  tool: { kind: "tool"; runSupplies?: readonly string[] };
};

export const projectedCapabilities = agentCapabilities.filter(
  (capability): capability is ProjectedCapability => capability.tool?.kind === "tool",
);

function runValuesOf(
  capability: ProjectedCapability,
  run: AgentRunContext,
): Record<string, unknown> {
  const values: Record<string, unknown> = {};

  for (const field of capability.tool.runSupplies ?? []) {
    if (field in run) values[field] = (run as unknown as Record<string, unknown>)[field];
  }

  return values;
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
 * is the capability's own input schema, and its execution is `invoke`, so the
 * agent reaches the same kernel a person's click does.
 */
export function createToolCatalog(ports: {
  workspaces: WorkspaceReader;
  rooms: RoomOwnerPort;
}): ToolCatalog {
  const contextFor = (run: AgentRunContext): CapabilityContext => ({
    actor: actorFor(run),
    workspaces: ports.workspaces,
    rooms: ports.rooms,
    organizations: unusedOrganizations,
    billing: unusedBilling,
  });

  return {
    definitions(): ToolDefinition[] {
      return projectedCapabilities.map((capability) => ({
        name: capability.name,
        description: capability.description,
        schema: modelInputOf(capability),
      }));
    },

    async execute(call, run): Promise<ToolResult> {
      const capability = projectedCapabilities.find((candidate) => candidate.name === call.name);

      if (capability === undefined) {
        return {
          ok: false,
          output: {
            ok: false,
            code: "not-found",
            error: `There is no tool called ${call.name}.`,
          } satisfies Result<object>,
        };
      }

      const result = await invoke(
        capability as AppCapability<unknown, Record<string, unknown>, unknown>,
        contextFor(run),
        // The run names the workspace; a model argument can only override a
        // field the capability did not hand it.
        { ...(call.args as Record<string, unknown>), ...runValuesOf(capability, run) },
      );

      return { ok: result.ok, output: result };
    },
  };
}

export function agentWorkspaces(findById: WorkspaceReader["findById"]): WorkspaceReader {
  return {
    findById,
    listForAccount: () => Promise.reject(new Error("The agent does not list accounts.")),
    create: () => Promise.reject(new Error("The agent does not create workspaces in this slice.")),
  };
}
