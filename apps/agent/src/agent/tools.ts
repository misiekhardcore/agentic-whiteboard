import type { ToolDefinition } from "@langchain/core/language_models/base";
import { callContext, capabilities, isPreparedCall, RUN_SUPPLIED_FIELDS } from "@v2/capabilities";
import type {
  AuditRecorderPort,
  BillingGateway,
  CapabilityCall,
  CapabilityContext,
  ChatThreadReader,
  HelpSearchPort,
  ModelSchema,
  PreparedCall as AuthorizedCall,
  RunSuppliedField,
  WorkspaceReader,
} from "@v2/capabilities";
import type {
  AgentActor,
  ApprovalKind,
  Outcome,
  Refusal,
  Result,
  RoomOwnerPort,
  UserActor,
} from "@v2/contracts";

import { toolDefinitions } from "./wire";

export type AgentRunContext = {
  runId: string;
  conversationId: string;
  messageId: string;
  workspaceId: string | null;
  organizationId: string;
  memberId: string;
  userId: string;
};

export type ToolCall = { id: string; name: string; args: unknown };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export type ToolResult = Outcome<{ output: unknown }, { output: unknown }>;

export function idempotencyKeyFor(runId: string, callId: string): string {
  return `${runId}-${callId}`.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 80);
}

export type PreparedCall = {
  toolCallId: string;
  name: string;
  args: Record<string, unknown>;
  call: CapabilityCall;
  authorization: AuthorizedCall;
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
    organizationId: run.organizationId,
    userId: run.userId,
    memberId: run.memberId,
  };
}

function personFor(run: AgentRunContext, userId: string): UserActor {
  return { type: "user", userId, organizationId: run.organizationId, memberId: run.memberId };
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
  } satisfies Result;
}

const noBillingContext: BillingGateway = {
  context: () => Promise.resolve(null),
  records: () =>
    Promise.resolve({
      entitlement: null,
      credits: { used: 0, reserved: 0 },
      subscription: null,
      paymentFailure: null,
      invoices: [],
    }),
  checkout: () => Promise.reject(new Error("billing_checkout was not expected")),
  portal: () => Promise.reject(new Error("billing_portal was not expected")),
  reserveCredits: () => Promise.reject(new Error("run_reserve was not expected")),
  settleRun: () => Promise.reject(new Error("run_settle was not expected")),
};

export function createToolCatalog(ports: {
  workspaces: WorkspaceReader;
  rooms: RoomOwnerPort;
  audit?: AuditRecorderPort;
  threads?: ChatThreadReader;
  billing?: BillingGateway;
  help?: HelpSearchPort;
}): ToolCatalog {
  const contextFor = (
    run: AgentRunContext,
    approvedByUserId: string | null = null,
  ): CapabilityContext =>
    callContext({
      actor: actorFor(run),
      workspaces: ports.workspaces,
      rooms: ports.rooms,
      audit: ports.audit,
      billing: ports.billing ?? noBillingContext,
      threads: ports.threads,
      help: ports.help,
      approvedByUserId,
    });

  const contextForPerson = (
    run: AgentRunContext,
    approverUserId: string,
    approvedByUserId: string | null = null,
  ): CapabilityContext => ({
    ...contextFor(run, approvedByUserId),
    actor: personFor(run, approverUserId),
  });

  function capabilityNamed(name: string): ToolCapability | undefined {
    return capabilities.find((candidate) => candidate.name === name);
  }

  const execute = async (prepared: PreparedCall, run: AgentRunContext): Promise<ToolResult> => {
    if (prepared.approval !== null) {
      return {
        ok: false,
        output: refusalOutput("This change needs a person's approval and none was given."),
      };
    }

    const result = await prepared.call.invoke(contextFor(run), prepared.authorization);
    return { ok: result.ok, output: result };
  };

  return {
    definitions(): ToolDefinition[] {
      return toolDefinitions();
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
            } satisfies Result,
          },
        };
      }

      const args = {
        ...(isRecord(call.args) ? call.args : {}),
        ...runValuesOf(capability, run, call.id),
      };

      const authorization = await capability.call.authorize(contextFor(run), args);

      if (!isPreparedCall(authorization)) {
        return { kind: "refused", result: { ok: false, output: authorization } };
      }

      return {
        kind: "ready",
        prepared: {
          toolCallId: call.id,
          name: capability.name,
          args,
          call: capability.call,
          authorization,
          description: capability.description,
          approval: capability.approval ?? null,
        },
      };
    },

    execute,

    async availability({ prepared, approverUserId, run }) {
      const authorization = await prepared.call.authorize(
        contextForPerson(run, approverUserId),
        prepared.args,
      );

      return isPreparedCall(authorization)
        ? { available: true }
        : {
            available: false,
            reason: `You cannot ${prepared.name} here, so this change cannot be approved.`,
          };
    },

    async commit({ prepared, approverUserId, run }): Promise<ToolResult> {
      const authorization = await prepared.call.authorize(
        contextForPerson(run, approverUserId, approverUserId),
        prepared.args,
      );

      if (!isPreparedCall(authorization)) {
        if (authorization.code === "invalid-input") {
          return { ok: false, output: authorization };
        }

        return {
          ok: false,
          output: refusalOutput(
            `You cannot ${prepared.name} yourself, so the approval was not applied.`,
          ),
        };
      }

      const result = await prepared.call.invoke(contextFor(run, approverUserId), authorization);
      return { ok: result.ok, output: result };
    },
  };
}

export function agentWorkspaces(port: WorkspaceReader): WorkspaceReader {
  return { ...port };
}
