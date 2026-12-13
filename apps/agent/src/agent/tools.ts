import type { ToolDefinition } from "@langchain/core/language_models/base";
import { capabilities, RUN_SUPPLIED_FIELDS } from "@v2/capabilities";
import type {
  BillingGateway,
  CapabilityCall,
  CapabilityContext,
  ChatThreadReader,
  ModelSchema,
  RunSuppliedField,
  WorkspaceReader,
} from "@v2/capabilities";
import type {
  AgentActor,
  ApprovalKind,
  AuditRecorder,
  Refusal,
  Result,
  RoomOwnerPort,
  UserActor,
} from "@v2/contracts";

import { capabilityNameOf, toolDefinitionOf } from "./wire";

export type AgentRunContext = {
  runId: string;
  conversationId: string;
  messageId: string;
  workspaceId: string | null;
  accountId: string;
  requestedByUserId: string;
};

export type ToolCall = { id: string; name: string; args: unknown };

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

export type ApprovalAvailability = { available: true } | { available: false; reason: string };

export type ToolCatalog = {
  definitions(): ToolDefinition[];
  prepare(call: ToolCall, run: AgentRunContext): Promise<PrepareOutcome>;
  execute(prepared: PreparedCall, run: AgentRunContext): Promise<ToolResult>;
  availability(input: {
    prepared: PreparedCall;
    approverUserId: string;
    run: AgentRunContext;
  }): Promise<ApprovalAvailability>;
  commit(input: {
    prepared: PreparedCall;
    approverUserId: string;
    run: AgentRunContext;
  }): Promise<ToolResult>;
};

type ToolCapability = (typeof capabilities)[number] & { modelSchema: ModelSchema };

const suppliedValues: Record<RunSuppliedField, (run: AgentRunContext, callId: string) => string> = {
  idempotencyKey: (run, callId) => idempotencyKeyFor(run.runId, callId),
};

function runValuesOf(
  capability: Pick<ToolCapability, "input">,
  run: AgentRunContext,
  callId: string,
): Record<string, unknown> {
  const shape = (capability.input as ModelSchema).shape;
  const values: Record<string, unknown> = {};

  for (const field of RUN_SUPPLIED_FIELDS) {
    if (!(field in shape)) continue;

    values[field] = suppliedValues[field](run, callId);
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

const unansweredThreads: ChatThreadReader = {
  findById: () => Promise.reject(new Error("a chat thread capability answers the agent")),
  list: () => Promise.reject(new Error("a chat thread capability answers the agent")),
  create: () => Promise.reject(new Error("a chat thread capability answers the agent")),
  fork: () => Promise.reject(new Error("a chat thread capability answers the agent")),
  rename: () => Promise.reject(new Error("a chat thread capability answers the agent")),
  setArchived: () => Promise.reject(new Error("a chat thread capability answers the agent")),
  remove: () => Promise.reject(new Error("a chat thread capability answers the agent")),
};

const unansweredBilling: BillingGateway = {
  account: () => Promise.resolve(null),
  records: () =>
    Promise.resolve({
      entitlement: null,
      credits: { used: 0, reserved: 0 },
      subscription: null,
      paymentFailure: null,
      invoices: [],
    }),
  checkout: () => Promise.reject(new Error("billing.checkout was not expected")),
  portal: () => Promise.reject(new Error("billing.portal was not expected")),
  reserveCredits: () => Promise.reject(new Error("run.reserve was not expected")),
  settleRun: () => Promise.reject(new Error("run.settle was not expected")),
};

export function createToolCatalog(ports: {
  workspaces: WorkspaceReader;
  rooms: RoomOwnerPort;
  audit?: AuditRecorder;
  threads?: ChatThreadReader;
  billing?: BillingGateway;
}): ToolCatalog {
  const contextFor = (
    run: AgentRunContext,
    approvedByUserId: string | null = null,
  ): CapabilityContext => ({
    actor: actorFor(run),
    workspaces: ports.workspaces,
    rooms: ports.rooms,
    audit: ports.audit,
    approvedByUserId,
    organizations: {
      facts: () => Promise.resolve(null),
      view: () => Promise.resolve(null),
      membership: () => Promise.resolve(null),
      member: () => Promise.resolve(null),
      create: () => Promise.reject(new Error("organization.create was not expected")),
      invite: () => Promise.reject(new Error("organization.invite was not expected")),
      remove: () => Promise.reject(new Error("organization.remove was not expected")),
      changeRole: () => Promise.reject(new Error("organization.changeRole was not expected")),
      rename: () => Promise.reject(new Error("organization.rename was not expected")),
      setLogo: () => Promise.reject(new Error("organization.setLogo was not expected")),
    },
    billing: ports.billing ?? unansweredBilling,
    threads: ports.threads ?? unansweredThreads,
  });

  function capabilityNamed(name: string): ToolCapability | undefined {
    const capabilityName = capabilityNameOf(name);
    return capabilities.find((candidate) => candidate.name === capabilityName);
  }

  const personAllows = async (
    prepared: PreparedCall,
    approverUserId: string,
    run: AgentRunContext,
  ): Promise<boolean> => {
    const allowed = await prepared.call.authorize(
      { ...contextFor(run), actor: personFor(approverUserId, run.accountId) },
      prepared.args,
    );

    return allowed !== null;
  };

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
    definitions(): ToolDefinition[] {
      return capabilities.map(toolDefinitionOf);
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

    async availability({ prepared, approverUserId, run }) {
      return (await personAllows(prepared, approverUserId, run))
        ? { available: true }
        : {
            available: false,
            reason: `You cannot ${prepared.name} here, so this change cannot be approved.`,
          };
    },

    async commit({ prepared, approverUserId, run }): Promise<ToolResult> {
      if (!(await personAllows(prepared, approverUserId, run))) {
        return {
          ok: false,
          output: refusalOutput(
            `You cannot ${prepared.name} yourself, so the approval was not applied.`,
          ),
        };
      }

      const result = await prepared.call.invoke(contextFor(run, approverUserId), prepared.args);
      return { ok: result.ok, output: result };
    },
  };
}

export function agentWorkspaces(port: WorkspaceReader): WorkspaceReader {
  return { ...port };
}
