import type { StructuredToolInterface } from "@langchain/core/tools";
import { agentCapabilities } from "@v2/capabilities";
import type {
  CapabilityCall,
  CapabilityContext,
  ModelSchema,
  ToolSuppliedField,
  WorkspaceReader,
} from "@v2/capabilities";
import type {
  AgentActor,
  ApprovalKind,
  Refusal,
  Result,
  RoomOwnerPort,
  UserActor,
} from "@v2/contracts";
import { tool } from "langchain/tools";

export type AgentRunContext = {
  runId: string;
  conversationId: string;
  messageId: string;
  workspaceId: string | null;
  accountId: string;
  requestedByUserId: string;
};

export type ToolCall = { id: string; name: string; args: unknown };

export type AgentTool = StructuredToolInterface;

export type ToolResult = { ok: boolean; output: unknown };

export function idempotencyKeyFor(runId: string, callId: string): string {
  return `${runId}-${callId}`.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 80);
}

export type PreparedCall = {
  toolCallId: string;
  name: string;
  args: Record<string, unknown>;
  call: CapabilityCall;
  description: string;
  approval: ApprovalKind | null;
};

export type PrepareOutcome =
  { kind: "ready"; prepared: PreparedCall } | { kind: "refused"; result: ToolResult };

export type ToolCatalog = {
  definitions(): AgentTool[];
  prepare(call: ToolCall, run: AgentRunContext): Promise<PrepareOutcome>;
  execute(prepared: PreparedCall, run: AgentRunContext): Promise<ToolResult>;
  commit(input: {
    prepared: PreparedCall;
    approverUserId: string;
    run: AgentRunContext;
  }): Promise<ToolResult>;
};

type ProjectedCapability = (typeof agentCapabilities)[number] & {
  tool: { kind: "tool"; runSupplies?: readonly ToolSuppliedField[] };
  modelSchema: ModelSchema;
};

export const projectedCapabilities = agentCapabilities.filter(
  (capability): capability is ProjectedCapability => capability.modelSchema !== undefined,
);

function agentTool(capability: ProjectedCapability) {
  return tool({
    name: capability.name,
    description: capability.description,
    schema: capability.modelSchema,
  });
}

const suppliedValues: Record<
  ToolSuppliedField,
  (run: AgentRunContext, callId: string) => string | null
> = {
  idempotencyKey: (run, callId) => idempotencyKeyFor(run.runId, callId),
  workspaceId: (run) => run.workspaceId,
};

function runValuesOf(
  capability: ProjectedCapability,
  run: AgentRunContext,
  callId: string,
): Record<string, unknown> {
  const values: Record<string, unknown> = {};

  for (const field of capability.tool.runSupplies ?? []) {
    const value = suppliedValues[field](run, callId);
    if (value !== null) values[field] = value;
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

function personFor(userId: string, accountId: string): UserActor {
  return { type: "user", userId, accountId };
}

function refusalOutput(error: string, code: Refusal["code"] = "forbidden") {
  return {
    ok: false,
    code,
    error,
    hint:
      code === "forbidden"
        ? "Tell the person what you tried and let them decide; do not retry it."
        : undefined,
  } satisfies Result<object>;
}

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

  function capabilityNamed(name: string): ProjectedCapability | undefined {
    return projectedCapabilities.find((candidate) => candidate.name === name);
  }

  const execute = async (prepared: PreparedCall, run: AgentRunContext): Promise<ToolResult> => {
    if (prepared.approval !== null) {
      return {
        ok: false,
        output: refusalOutput("This change needs a person's approval and none was given."),
      };
    }

    const result = await prepared.call.invoke(contextFor(run), prepared.args);
    return { ok: result.ok, output: result };
  };

  return {
    definitions(): AgentTool[] {
      return projectedCapabilities.map(agentTool);
    },

    async prepare(call, run): Promise<PrepareOutcome> {
      const capability = capabilityNamed(call.name);

      if (capability === undefined) {
        return {
          kind: "refused",
          result: {
            ok: false,
            output: {
              ok: false,
              code: "not-found",
              error: `There is no tool called ${call.name}.`,
            } satisfies Result<object>,
          },
        };
      }

      const args = {
        ...(call.args as Record<string, unknown>),
        ...runValuesOf(capability, run, call.id),
      };

      const allowed = await capability.call.authorize(contextFor(run), args);

      if (allowed === null) {
        return {
          kind: "refused",
          result: {
            ok: false,
            output: {
              ok: false,
              code: "not-found",
              error: "That item could not be found.",
            } satisfies Result<object>,
          },
        };
      }

      return {
        kind: "ready",
        prepared: {
          toolCallId: call.id,
          name: capability.name,
          args,
          call: capability.call,
          description: capability.description,
          approval: capability.approval ?? null,
        },
      };
    },

    execute,

    async commit({ prepared, approverUserId, run }): Promise<ToolResult> {
      const approver = personFor(approverUserId, run.accountId);

      const allowed = await prepared.call.authorize(
        { ...contextFor(run), actor: approver },
        prepared.args,
      );

      if (allowed === null) {
        return {
          ok: false,
          output: refusalOutput(
            `You cannot ${prepared.name} yourself, so the approval was not applied.`,
          ),
        };
      }

      const result = await prepared.call.invoke(contextFor(run), prepared.args);
      return { ok: result.ok, output: result };
    },
  };
}

export function agentWorkspaces(
  port: Pick<WorkspaceReader, "findById" | "setArchived">,
): WorkspaceReader {
  return {
    ...port,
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
