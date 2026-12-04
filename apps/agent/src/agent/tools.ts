import { agentCapabilities, invoke } from "@v2/capabilities";
import type { AppCapability, CapabilityContext, WorkspaceReader } from "@v2/capabilities";
import type { AgentActor, Result, RoomOwnerPort } from "@v2/contracts";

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
  /** The wire schema: the capability's `parameters`, already trimmed of noise. */
  parameters: Record<string, unknown>;
};

export type ToolResult = { ok: boolean; output: unknown };

/**
 * The replay key is the run's and the call's, never the model's. It is stable
 * across a retry of the same call, so the room applies the action once.
 */
export function idempotencyKeyFor(runId: string, callId: string): string {
  return `${runId}-${callId}`.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 80);
}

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
    organizations: {
      facts: () => Promise.resolve(null),
      view: () => Promise.resolve(null),
      membership: () => Promise.resolve(null),
      member: () => Promise.resolve(null),
      create: () => Promise.reject(new Error("organization.create was not expected")),
      invite: () => Promise.reject(new Error("organization.invite was not expected")),
      remove: () => Promise.reject(new Error("organization.remove was not expected")),
      changeRole: () => Promise.reject(new Error("organization.changeRole was not expected")),
    },
    billing: {
      account: () => Promise.resolve(null),
      records: () =>
        Promise.resolve({
          entitlement: null,
          subscription: null,
          paymentFailure: null,
          invoices: [],
        }),
      checkout: () => Promise.reject(new Error("billing.checkout was not expected")),
      portal: () => Promise.reject(new Error("billing.portal was not expected")),
    },
  });

  return {
    definitions(): ToolDefinition[] {
      // `parameters` is derived once at definition, not here: re-serializing
      // the validator schema is what put `$schema`, patterns and bounds back on
      // the wire after they had been trimmed.
      return projectedCapabilities.map((capability) => ({
        name: capability.name,
        description: capability.description,
        parameters: capability.parameters ?? { type: "object", properties: {} },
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

      // The run names the workspace and stamps the replay key; a model
      // argument can only override a field the capability did not hand it.
      const supplied = capability.tool?.runSupplies ?? [];
      const result = await invoke(
        capability as AppCapability<unknown, Record<string, unknown>, unknown>,
        contextFor(run),
        {
          ...(call.args as Record<string, unknown>),
          ...runValuesOf(capability, run),
          ...(supplied.includes("idempotencyKey")
            ? { idempotencyKey: idempotencyKeyFor(run.runId, call.id) }
            : {}),
        },
      );

      return { ok: result.ok, output: result };
    },
  };
}

export function agentWorkspaces(findById: WorkspaceReader["findById"]): WorkspaceReader {
  return {
    findById,
    listForAccount: () =>
      Promise.reject(
        new Error(
          "The agent does not list accounts. This slice does not implement account listing.",
        ),
      ),
    create: () =>
      Promise.reject(
        new Error(
          "The agent does not create workspaces in this slice. This slice does not implement workspace creation.",
        ),
      ),
  };
}
