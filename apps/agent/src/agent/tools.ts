import { agentCapabilities, invoke } from "@v2/capabilities";
import type { AppCapability, CapabilityContext, WorkspaceReader } from "@v2/capabilities";
import type {
  AgentActor,
  AgentApproval,
  ApprovalCard,
  ApprovalKind,
  Refusal,
  Result,
  RoomOwnerPort,
  UserActor,
} from "@v2/contracts";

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

/** A call that passed the kernel's caller, input and authorization checks. */
export type PreparedCall = {
  toolCallId: string;
  name: string;
  args: Record<string, unknown>;
  capability: AppCapability<unknown, Record<string, unknown>, unknown>;
  resource: unknown;
  /** The declaration, straight from the capability. */
  approval: ApprovalKind | null;
  /** The card the gate parks with; present exactly when `approval` is. */
  card: ApprovalCard | null;
};

export type PrepareOutcome =
  { kind: "ready"; prepared: PreparedCall } | { kind: "refused"; result: ToolResult };

/**
 * Tools are executed through the capability kernel, never directly. A gated
 * capability has no ordinary execute: it is prepared (authorized), parked and
 * then committed from the durable approval row.
 */
export type ToolCatalog = {
  definitions(): ToolDefinition[];
  prepare(call: ToolCall, run: AgentRunContext): Promise<PrepareOutcome>;
  execute(prepared: PreparedCall, run: AgentRunContext): Promise<ToolResult>;
  /** Applies an approved call, re-authorized with the person who approved it. */
  commit(input: { approval: AgentApproval; run: AgentRunContext }): Promise<ToolResult>;
  /** Whether the person the card was shown to could make this change themselves. */
  canDecide(approval: AgentApproval, run: AgentRunContext): Promise<boolean>;
};

/** A capability the registry projects as a tool, narrowed to its projection. */
type ProjectedCapability = (typeof agentCapabilities)[number] & {
  tool: { kind: "tool"; runSupplies?: readonly string[] };
};

export const projectedCapabilities = agentCapabilities.filter(
  (capability): capability is ProjectedCapability => capability.tool?.kind === "tool",
);

function widened(
  capability: ProjectedCapability,
): AppCapability<unknown, Record<string, unknown>, unknown> {
  return capability as unknown as AppCapability<unknown, Record<string, unknown>, unknown>;
}

function runValuesOf(
  capability: ProjectedCapability,
  run: AgentRunContext,
  callId: string,
): Record<string, unknown> {
  const values: Record<string, unknown> = {};

  for (const field of capability.tool.runSupplies ?? []) {
    if (field === "idempotencyKey") values[field] = idempotencyKeyFor(run.runId, callId);
    else if (field in run) values[field] = (run as unknown as Record<string, unknown>)[field];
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

function refusalOutput(capability: string, error: string, code: Refusal["code"] = "forbidden") {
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

  function capabilityNamed(name: string): ProjectedCapability | undefined {
    return projectedCapabilities.find((candidate) => candidate.name === name);
  }

  const execute = async (prepared: PreparedCall, run: AgentRunContext): Promise<ToolResult> => {
    // A gated change never runs through the ordinary path, not even with the
    // capability in hand: the approval row is the only door.
    if (prepared.approval !== null) {
      return {
        ok: false,
        output: refusalOutput(
          prepared.name,
          "This change needs a person's approval and none was given.",
        ),
      };
    }

    const result = await invoke(prepared.capability, contextFor(run), prepared.args);
    if (!result.ok) return { ok: false, output: result };

    if (prepared.capability.verify !== undefined) {
      const verification = await prepared.capability.verify(contextFor(run), prepared.args, result);
      if (!verification.ok) {
        return {
          ok: false,
          output: {
            ok: false,
            code: "conflict",
            error: verification.error,
          } satisfies Result<object>,
        };
      }
    }

    return { ok: true, output: result };
  };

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

      const narrowed = widened(capability);
      // The run names the workspace and stamps the replay key; a model argument
      // can only fill a field the capability did not hand it.
      const args = {
        ...(call.args as Record<string, unknown>),
        ...runValuesOf(capability, run, call.id),
      };

      const context = contextFor(run);
      const resource =
        narrowed.authorize === undefined ? undefined : await narrowed.authorize(context, args);

      if (narrowed.authorize !== undefined && resource === null) {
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

      const approval = narrowed.approval ?? null;
      const card =
        approval === null ? null : (narrowed.approvalCard?.(context, args, resource) ?? null);

      if (approval !== null && card === null) {
        return {
          kind: "refused",
          result: {
            ok: false,
            output: refusalOutput(
              capability.name,
              "This change has no approval card, so it was not offered.",
              "unavailable",
            ),
          },
        };
      }

      return {
        kind: "ready",
        prepared: {
          toolCallId: call.id,
          name: capability.name,
          args,
          capability: narrowed,
          resource,
          approval,
          card,
        },
      };
    },

    execute,

    async commit({ approval, run }): Promise<ToolResult> {
      if (approval.runId !== run.runId || approval.conversationId !== run.conversationId) {
        return {
          ok: false,
          output: refusalOutput(
            approval.capability,
            "That approval belongs to another conversation, so nothing was applied.",
          ),
        };
      }

      if (approval.status !== "approved") {
        return {
          ok: false,
          output: refusalOutput(
            approval.capability,
            "That change was not approved, so nothing was applied.",
          ),
        };
      }

      const capability = capabilityNamed(approval.capability);
      if (capability === undefined || capability.approval === undefined) {
        return {
          ok: false,
          output: refusalOutput(
            approval.capability,
            "That operation does not wait for an approval, so it was not applied from one.",
          ),
        };
      }

      if (capability.approval !== approval.approval) {
        return {
          ok: false,
          output: refusalOutput(
            approval.capability,
            "The approval does not match the operation it names, so nothing was applied.",
            "conflict",
          ),
        };
      }

      if (approval.decidedByUserId === null || approval.decidedByUserId === "") {
        return {
          ok: false,
          output: refusalOutput(approval.capability, "That approval has no approver named."),
        };
      }

      const narrowed = widened(capability);
      const approver = personFor(approval.decidedByUserId, run.accountId);

      // The approval lends no authority: the person who answered it must be able
      // to make this change themselves, re-read fresh at commit time.
      if (narrowed.authorize !== undefined) {
        const allowed = await narrowed.authorize(
          { ...contextFor(run), actor: approver },
          approval.input,
        );
        if (allowed === null) {
          return {
            ok: false,
            output: refusalOutput(
              approval.capability,
              `You cannot ${approval.capability} yourself, so the approval was not applied.`,
            ),
          };
        }
      }

      const result = await invoke(narrowed, contextFor(run), approval.input);
      if (!result.ok) return { ok: false, output: result };

      if (narrowed.verify !== undefined) {
        const verification = await narrowed.verify(contextFor(run), approval.input, result);
        if (!verification.ok) {
          return {
            ok: false,
            output: {
              ok: false,
              code: "conflict",
              error: verification.error,
            } satisfies Result<object>,
          };
        }
      }

      return { ok: true, output: result };
    },

    async canDecide(approval, run): Promise<boolean> {
      const capability = capabilityNamed(approval.capability);
      if (capability === undefined || capability.approval === undefined) return false;

      const narrowed = widened(capability);
      if (narrowed.authorize === undefined) return true;

      const viewer = personFor(approval.requestedByUserId, run.accountId);
      const allowed = await narrowed.authorize(
        { ...contextFor(run), actor: viewer },
        approval.input,
      );

      return allowed !== null;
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
