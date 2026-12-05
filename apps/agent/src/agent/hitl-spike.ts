/**
 * Spike: the approval gate expressed as LangChain's `humanInTheLoopMiddleware`
 * in per-call mode, with the policy generated from the capability registry
 * instead of a hand-rolled `interrupt()` node.
 *
 * Nothing here is wired into the service. The point is to settle, with tests,
 * what the middleware can and cannot carry before any port:
 *
 *   - which calls park (the registry says, not the prompt);
 *   - what the person sees on the card (the capability's `approvalCard`, read
 *     from the store, never from the model's arguments);
 *   - what each decision does (approve runs the tool, reject hands the model a
 *     readable message and writes nothing, edit runs the person's arguments);
 *   - that `when` is a pure function of the call, because it re-runs on resume.
 *
 * The capability is still the only door to the database: the tool wrapper calls
 * `invoke`, exactly like a person's click would.
 */
import type { CapabilityContext, WorkspaceReader } from "@v2/capabilities";
import { agentCapabilities, invoke } from "@v2/capabilities";
import type { AgentActor, ApprovalCard } from "@v2/contracts";
import type { InterruptOnConfig } from "langchain";
import { tool } from "langchain";

/** A capability the agent may call, narrowed to its tool projection. */
export type Projected = (typeof agentCapabilities)[number] & {
  tool: { kind: "tool"; runSupplies?: readonly string[] };
};

type Widened = {
  name: string;
  description: string;
  input: unknown;
  approval?: unknown;
  approvalCard?: (
    context: CapabilityContext,
    input: Record<string, unknown>,
    resource: unknown,
  ) => ApprovalCard;
  authorize?: (context: CapabilityContext, input: Record<string, unknown>) => Promise<unknown>;
};

function widened(capability: Projected): Widened {
  return capability as unknown as Widened;
}

export const projected = agentCapabilities.filter(
  (capability): capability is Projected => capability.tool?.kind === "tool",
);

/** Every capability the registry says waits for a person, however it is called. */
export const gated = projected.filter((capability) => capability.approval !== undefined);

/** The card, rendered from the capability and the row it authorizes. */
export async function cardTextFor(
  capability: Projected,
  context: CapabilityContext,
  args: Record<string, unknown>,
): Promise<string | null> {
  const shape = widened(capability);
  if (shape.approvalCard === undefined) return null;

  const resource = shape.authorize === undefined ? undefined : await shape.authorize(context, args);
  const card = shape.approvalCard(context, args, resource);

  return `${card.title} — ${card.target}. ${card.consequence}`;
}

/**
 * One `interruptOn` entry per gated capability, so a capability that declares
 * an approval cannot ship ungated: the registry is the policy.
 *
 * `when` re-runs on resume and must return the same answer for the same call,
 * so it reads nothing but the call's arguments. Today every declared gate is
 * unconditional; a conditional gate would narrow the same predicate.
 */
export function interruptOnFromRegistry(
  context: () => CapabilityContext,
  capabilities: readonly Projected[] = gated,
): Record<string, InterruptOnConfig> {
  return Object.fromEntries(
    capabilities.map((capability) => [
      capability.name,
      {
        allowedDecisions: ["approve", "reject", "edit"],
        when: () => gateApplies(capability),
        // A gated capability has a card by definition; the fallback keeps the
        // return type honest for the middleware, which wants a string.
        description: (toolCall: { args: Record<string, unknown> }) =>
          cardTextFor(capability, context(), toolCall.args).then(
            (text) => text ?? `${capability.name} waits for your approval.`,
          ),
      } satisfies InterruptOnConfig,
    ]),
  );
}

/** Pure: the same call always answers the same way, on resume too. */
export function gateApplies(capability: Projected): boolean {
  return capability.approval !== undefined;
}

export function agentActorFor(run: {
  runId: string;
  accountId: string;
  requestedByUserId: string;
}): AgentActor {
  return {
    type: "agent",
    runId: run.runId,
    accountId: run.accountId,
    requestedByUserId: run.requestedByUserId,
  };
}

/**
 * The same context the service builds, minus the ports this spike never
 * reaches: a gated capability that touches a room still goes through `invoke`,
 * so a stub that rejects loudly is the honest thing to pass.
 */
export function contextFor(actor: AgentActor, workspaces: WorkspaceReader): CapabilityContext {
  return {
    actor,
    workspaces,
    rooms: {
      snapshot: () => Promise.reject(new Error("no room in this spike")),
      apply: () => Promise.reject(new Error("no room in this spike")),
      save: () => Promise.reject(new Error("no room in this spike")),
      revoke: () => Promise.reject(new Error("no room in this spike")),
    },
    organizations: {
      facts: () => Promise.resolve(null),
      view: () => Promise.resolve(null),
      membership: () => Promise.resolve(null),
      member: () => Promise.resolve(null),
      create: () => Promise.reject(new Error("no organization in this spike")),
      invite: () => Promise.reject(new Error("no organization in this spike")),
      remove: () => Promise.reject(new Error("no organization in this spike")),
      changeRole: () => Promise.reject(new Error("no organization in this spike")),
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
      checkout: () => Promise.reject(new Error("no billing in this spike")),
      portal: () => Promise.reject(new Error("no billing in this spike")),
    },
  };
}

/**
 * Tools are thin wrappers over `invoke`: the model's arguments go in, the
 * capability's own authorization and effect happen once, and the wrapper never
 * decides whether an approval happened.
 */
export function toolsFor(
  context: () => CapabilityContext,
  capabilities: readonly Projected[] = projected,
) {
  return capabilities.map((capability) =>
    tool(
      async (args: Record<string, unknown>) => {
        const result = await invoke(capability as never, context(), args as never);
        return JSON.stringify(result);
      },
      {
        name: capability.name,
        description: capability.description,
        schema: widened(capability).input as never,
      },
    ),
  );
}

/** The registry backstop: a gated capability the policy forgot. */
export function missingFrom(
  policy: Record<string, unknown>,
  capabilities: readonly Projected[] = gated,
): string[] {
  return capabilities.map((capability) => capability.name).filter((name) => !(name in policy));
}
