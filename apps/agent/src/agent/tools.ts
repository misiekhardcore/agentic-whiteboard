import type { StructuredToolInterface } from "@langchain/core/tools";
import { agentAnswerFor, capabilities } from "@v2/capabilities";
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

/** The tool the catalog hands the graph: LangChain's own tool interface. */
export type AgentTool = StructuredToolInterface;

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
  /** The capability's own call path, bound where its input type was known. */
  call: CapabilityCall;
  /** The capability's description: what the model reads, and what the card shows. */
  description: string;
  /** The declaration, straight from the capability. */
  approval: ApprovalKind | null;
};

export type PrepareOutcome =
  { kind: "ready"; prepared: PreparedCall } | { kind: "refused"; result: ToolResult };

/**
 * Tools are executed through the capability kernel, never directly. A gated
 * capability has no ordinary execute: it is prepared (authorized), parked, and
 * committed only once a person answers.
 */
export type ToolCatalog = {
  /** What the model is bound to, one per capability the registry projects. */
  definitions(): AgentTool[];
  prepare(call: ToolCall, run: AgentRunContext): Promise<PrepareOutcome>;
  execute(prepared: PreparedCall, run: AgentRunContext): Promise<ToolResult>;
  /** Applies a prepared call, re-authorized as the person who approved it. */
  commit(input: {
    prepared: PreparedCall;
    approverUserId: string;
    run: AgentRunContext;
  }): Promise<ToolResult>;
};

/** One capability in the registry, with the schema the model is bound to. */
type ToolCapability = (typeof capabilities)[number] & { modelSchema: ModelSchema };

/**
 * A tool is a LangChain definition and nothing more: the capability's name, the
 * description the model reads and the schema it fills in. There is no
 * implementation here because no tool executes itself — the catalog prepares,
 * authorizes and commits every call through the kernel.
 */
function agentTool(capability: ToolCapability) {
  return tool({
    name: capability.name,
    description: capability.description,
    schema: capability.modelSchema,
  });
}

/**
 * What the run supplies for each field it withholds from the model. The record
 * is keyed by the same union the capabilities declare, so every named field has
 * a value here and a misspelled one cannot compile.
 */
const suppliedValues: Record<
  ToolSuppliedField,
  (run: AgentRunContext, callId: string) => string | null
> = {
  idempotencyKey: (run, callId) => idempotencyKeyFor(run.runId, callId),
  workspaceId: (run) => run.workspaceId,
};

function runValuesOf(
  capability: Pick<ToolCapability, "tool">,
  run: AgentRunContext,
  callId: string,
): Record<string, unknown> {
  const values: Record<string, unknown> = {};

  for (const field of capability.tool?.runSupplies ?? []) {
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

  function capabilityNamed(name: string): ToolCapability | undefined {
    return capabilities.find((candidate) => candidate.name === name);
  }

  const execute = async (prepared: PreparedCall, run: AgentRunContext): Promise<ToolResult> => {
    // A gated change never runs through the ordinary path, not even with the
    // capability in hand: only `commit`, after a person answers, may apply it.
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
      // Every capability is a tool: the model may ask for any of them, and the
      // capability's treatment decides whether the answer is an action, a
      // steps card or the recorded reason it cannot act. The tool carries the
      // capability's own schema; LangChain is what turns it into a provider's
      // wire shape, so nothing is projected twice.
      return capabilities.map(agentTool);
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

      // The treatment is resolved before authorization: an account-owned
      // action has no row for the agent to load, and the ports an agent run
      // stubs would turn the guidance into "that item could not be found".
      // The answer is ordinary text the model relays, not a card to render.
      const answer = agentAnswerFor(capability);
      if (answer !== null) {
        return {
          kind: "refused",
          result: {
            ok: false,
            output: {
              ok: false,
              code: "forbidden",
              error: "That operation is not available here.",
              hint: answer,
            } satisfies Result<object>,
          },
        };
      }

      // The run names the workspace and stamps the replay key; a model argument
      // can only fill a field the capability did not hand it.
      const args = {
        ...(call.args as Record<string, unknown>),
        ...runValuesOf(capability, run, call.id),
      };

      // `authorize` is the capability's own, reached through its bound call so
      // its input type does not have to be known here.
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
      // The call was prepared when it parked, so its capability and arguments
      // come from the checkpoint's interrupt, never from the model's second
      // attempt.
      const approver = personFor(approverUserId, run.accountId);

      // The approval lends no authority: the person who answered it must be able
      // to make this change themselves, re-read fresh at commit time.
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
